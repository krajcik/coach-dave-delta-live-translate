const { app, webContents } = require('electron');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const BRIDGE_MARKER = '__cddLiveTranslateInstalled';
const DEFAULT_TARGET_LANGUAGE = process.env.CDD_TRANSLATE_TO || 'Russian';
const DEFAULT_CONTEXT = process.env.CDD_TRANSLATE_CONTEXT || 'racing telemetry coaching app';
const URL_PATTERN = new RegExp(
  process.env.CDD_TRANSLATE_URL_REGEX || '^https://delta\\.coachdaveacademy\\.com',
  'i'
);
const BATCH_SIZE = Number(process.env.CDD_TRANSLATE_BATCH_SIZE || 64);
const RETRY_MS = Number(process.env.CDD_TRANSLATE_RETRY_MS || 15000);

let installed = false;
let logFilePath = process.env.CDD_TRANSLATE_LOG_FILE || null;

function writeLog(message) {
  if (!logFilePath) {
    return;
  }

  try {
    const line = `[${new Date().toISOString()}] ${message}\n`;
    fs.appendFileSync(logFilePath, line, 'utf8');
  } catch {}
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function loadJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveJson(filePath, value) {
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function sanitizeTranslation(value, original) {
  if (typeof value !== 'string') {
    return original;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return original;
  }

  return trimmed
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\r/g, '')
    .trim();
}

function parseJsonArrayOutput(raw, expectedLength) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return null;
  }

  const candidates = [raw.trim()];
  const firstBracket = raw.indexOf('[');
  const lastBracket = raw.lastIndexOf(']');

  if (firstBracket !== -1 && lastBracket !== -1 && lastBracket > firstBracket) {
    candidates.push(raw.slice(firstBracket, lastBracket + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed) && parsed.length === expectedLength) {
        return parsed;
      }
    } catch {}
  }

  return null;
}

function slugifyLanguageName(value) {
  return String(value || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'default';
}

function resolveCodexCommand() {
  if (process.env.CDD_CODEX_COMMAND) {
    return process.env.CDD_CODEX_COMMAND;
  }

  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || '', 'npm', 'codex.cmd');
  }

  return 'codex';
}

function buildPrompt(texts) {
  return [
    `Translate the JSON array of UI strings from English to ${DEFAULT_TARGET_LANGUAGE}.`,
    `Context: ${DEFAULT_CONTEXT}.`,
    'Requirements:',
    '- keep the same array length and order',
    '- preserve numbers, abbreviations, punctuation, telemetry values, and units',
    '- translate naturally for the given context',
    '- keep product names, simulator names, and proper nouns unchanged when appropriate',
    '- if a string should remain unchanged, return it unchanged',
    '- return ONLY a JSON array of strings and nothing else',
    '',
    JSON.stringify(texts)
  ].join('\n');
}

function translateBatchWithCodex(codexCmd, workDir, texts) {
  return new Promise((resolve) => {
    if (!texts.length) {
      resolve([]);
      return;
    }

    const child = spawn(
      codexCmd,
      [
        'exec',
        '-m',
        process.env.CDD_CODEX_MODEL || 'gpt-5.4-mini',
        '--skip-git-repo-check',
        '--dangerously-bypass-approvals-and-sandbox',
        '-s',
        process.env.CDD_CODEX_SANDBOX || 'danger-full-access',
        '--color',
        'never',
        '-C',
        workDir,
        '-'
      ],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      }
    );

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      writeLog(`codex spawn error: ${error && error.message ? error.message : error}`);
      resolve(texts.slice());
    });
    child.on('close', (code) => {
      const parsed = parseJsonArrayOutput(stdout, texts.length);

      if (code !== 0) {
        writeLog(`codex exit code=${code} stderr=${stderr.trim().slice(0, 500)}`);
      }

      if (!Array.isArray(parsed) || parsed.length !== texts.length) {
        writeLog(`codex parse fallback raw=${String(stdout).slice(0, 500)}`);
        resolve(texts.slice());
        return;
      }

      resolve(parsed.map((value, index) => sanitizeTranslation(value, texts[index])));
    });

    child.stdin.write(buildPrompt(texts), 'utf8');
    child.stdin.end();
  });
}

function createInjectionScript(endpoint) {
  return `
(() => {
  if (window.${BRIDGE_MARKER}) {
    return;
  }
  window.${BRIDGE_MARKER} = true;

  const ENDPOINT = ${JSON.stringify(endpoint)};
  const localCache = new Map();
  const pending = new Map();
  const retryAfter = new Map();
  let flushTimer = null;

  const TEXT_SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION']);

  function normalize(value) {
    return (value || '').replace(/\\s+/g, ' ').trim();
  }

  function looksTranslatable(text) {
    if (!text) return false;
    const normalized = normalize(text);
    if (!normalized) return false;
    if (normalized.length < 2 || normalized.length > 240) return false;
    if (!/[A-Za-z]/.test(normalized)) return false;
    if (/^[\\d\\s.,:%+\\-_/()]+$/.test(normalized)) return false;
    return true;
  }

  function isVisible(element) {
    if (!element || !element.isConnected) return false;
    if (TEXT_SKIP_TAGS.has(element.tagName)) return false;
    const style = window.getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return true;
  }

  function shouldHandleNode(node) {
    const parent = node.parentElement;
    if (!parent) return false;
    if (!isVisible(parent)) return false;
    if (parent.closest('[data-live-translate-skip="1"]')) return false;
    return looksTranslatable(node.nodeValue);
  }

  function scheduleFlush() {
    if (flushTimer) {
      return;
    }
    flushTimer = setTimeout(flush, 150);
  }

  async function requestTranslations(texts) {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ texts })
    });

    if (!response.ok) {
      throw new Error('Translation request failed: ' + response.status);
    }

    return response.json();
  }

  function applyTranslation(node, original, translated) {
    if (!node.isConnected) return;
    if (normalize(node.nodeValue) !== normalize(original)) return;
    if (!translated || normalize(translated) === normalize(original)) return;
    node.nodeValue = translated;
  }

  async function flush() {
    flushTimer = null;
    const batch = Array.from(pending.entries());
    pending.clear();
    if (!batch.length) return;

    const uniqueTexts = [];
    const seen = new Set();
    for (const [text] of batch) {
      if (!seen.has(text)) {
        uniqueTexts.push(text);
        seen.add(text);
      }
    }

    const missingTexts = uniqueTexts.filter((text) => !localCache.has(text));
    if (missingTexts.length) {
      try {
        const payload = await requestTranslations(missingTexts);
        const translations = Array.isArray(payload.translations) ? payload.translations : missingTexts;
        const ready = Array.isArray(payload.ready) ? payload.ready : missingTexts.map(() => false);

        missingTexts.forEach((text, index) => {
          const translated = translations[index] || text;
          if (ready[index]) {
            localCache.set(text, translated);
            retryAfter.delete(text);
          } else {
            retryAfter.set(text, Date.now() + ${JSON.stringify(RETRY_MS)});
          }
        });
      } catch (error) {
        console.error('[cdd-live-translate] translation request failed', error);
        missingTexts.forEach((text) => {
          retryAfter.set(text, Date.now() + ${JSON.stringify(RETRY_MS)});
        });
      }
    }

    for (const [text, nodes] of batch) {
      const translated = localCache.get(text) || text;
      for (const item of nodes) {
        applyTranslation(item.node, item.original, translated);
      }
    }
  }

  function enqueueNode(node) {
    if (!shouldHandleNode(node)) {
      return;
    }

    const original = normalize(node.nodeValue);
    if (!original) {
      return;
    }

    if (!localCache.has(original)) {
      const retryAt = retryAfter.get(original);
      if (retryAt && retryAt > Date.now()) {
        return;
      }
    }

    if (!pending.has(original)) {
      pending.set(original, []);
    }
    pending.get(original).push({ node, original });
    scheduleFlush();
  }

  function scanTree(root) {
    if (!root) {
      return;
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let current;
    while ((current = walker.nextNode())) {
      enqueueNode(current);
    }
  }

  scanTree(document.body);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') {
        enqueueNode(mutation.target);
        continue;
      }

      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          enqueueNode(node);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          scanTree(node);
        }
      }
    }
  });

  observer.observe(document.documentElement || document.body, {
    childList: true,
    characterData: true,
    subtree: true
  });

  setInterval(() => scanTree(document.body), 3000);
})();
`;
}

function install() {
  if (installed) {
    return;
  }
  installed = true;

  app.whenReady().then(() => {
    const userDataDir = app.getPath('userData');
    const cacheDir = path.join(userDataDir, 'live-translate');
    const languageSlug = slugifyLanguageName(DEFAULT_TARGET_LANGUAGE);
    const cacheFile = path.join(cacheDir, `translations.${languageSlug}.json`);
    const workDir = process.env.USERPROFILE || process.cwd();
    const codexCmd = resolveCodexCommand();
    const translateQueue = [];
    const queuedTexts = new Set();
    const cache = loadJson(cacheFile, {});
    let translatorBusy = false;

    ensureDir(cacheDir);
    if (!logFilePath) {
      logFilePath = path.join(cacheDir, 'bridge.log');
    }
    writeLog(`bridge started language=${DEFAULT_TARGET_LANGUAGE}`);

    const persistCache = () => {
      saveJson(cacheFile, cache);
    };

    const pumpQueue = async () => {
      if (translatorBusy || !translateQueue.length) {
        return;
      }

      translatorBusy = true;
      const batch = translateQueue.splice(0, Math.max(1, BATCH_SIZE));
      batch.forEach((text) => queuedTexts.delete(text));

      try {
        writeLog(`translating batch size=${batch.length}`);
        const translated = await translateBatchWithCodex(codexCmd, workDir, batch);
        translated.forEach((value, index) => {
          const source = batch[index];
          cache[source] = sanitizeTranslation(value, source);
        });
        persistCache();
      } catch (error) {
        writeLog(`background translate error: ${error && error.stack ? error.stack : error}`);
      } finally {
        translatorBusy = false;
        if (translateQueue.length) {
          setImmediate(pumpQueue);
        }
      }
    };

    const enqueueForTranslation = (texts) => {
      let added = 0;
      for (const text of texts) {
        if (!text || Object.prototype.hasOwnProperty.call(cache, text) || queuedTexts.has(text)) {
          continue;
        }
        queuedTexts.add(text);
        translateQueue.push(text);
        added += 1;
      }

      if (added) {
        setImmediate(pumpQueue);
      }
    };

    const server = http.createServer((req, res) => {
      const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      };

      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }

      if (req.method !== 'POST' || req.url !== '/translate') {
        res.writeHead(404, corsHeaders);
        res.end();
        return;
      }

      let rawBody = '';
      req.on('data', (chunk) => {
        rawBody += chunk.toString('utf8');
      });

      req.on('end', () => {
        try {
          const parsed = JSON.parse(rawBody || '{}');
          const texts = Array.isArray(parsed.texts) ? parsed.texts : [];
          const translations = texts.map((text) => {
            if (typeof text !== 'string') {
              return text;
            }
            return Object.prototype.hasOwnProperty.call(cache, text) ? cache[text] : text;
          });
          const ready = texts.map((text) => (
            typeof text === 'string' && Object.prototype.hasOwnProperty.call(cache, text)
          ));
          const missing = texts.filter((text) => (
            typeof text === 'string' &&
            text.trim() &&
            !Object.prototype.hasOwnProperty.call(cache, text)
          ));

          if (missing.length) {
            enqueueForTranslation(missing);
          }

          res.writeHead(200, {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8'
          });
          res.end(JSON.stringify({ translations, ready }));
        } catch (error) {
          writeLog(`translate handler error: ${error && error.stack ? error.stack : error}`);
          res.writeHead(500, {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8'
          });
          res.end(JSON.stringify({ error: error && error.message ? error.message : 'translation-error' }));
        }
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const endpoint = `http://127.0.0.1:${address.port}/translate`;
      const injectionScript = createInjectionScript(endpoint);
      const attached = new WeakSet();

      writeLog(`server listening endpoint=${endpoint}`);

      const maybeInject = (contents, reason) => {
        try {
          const url = contents.getURL();
          if (!URL_PATTERN.test(url)) {
            return;
          }

          contents.executeJavaScript(injectionScript).then(() => {
            writeLog(`injected url=${url} reason=${reason}`);
          }).catch((error) => {
            writeLog(`executeJavaScript error: ${error && error.stack ? error.stack : error}`);
          });
        } catch (error) {
          writeLog(`inject failure: ${error && error.stack ? error.stack : error}`);
        }
      };

      const attachToContents = (contents, reason) => {
        if (!contents || attached.has(contents)) {
          return;
        }

        attached.add(contents);
        contents.on('dom-ready', () => maybeInject(contents, 'dom-ready'));
        contents.on('did-finish-load', () => maybeInject(contents, 'did-finish-load'));
        contents.on('did-navigate', () => maybeInject(contents, 'did-navigate'));
        contents.on('did-navigate-in-page', () => maybeInject(contents, 'did-navigate-in-page'));
        contents.on('did-stop-loading', () => maybeInject(contents, 'did-stop-loading'));
        maybeInject(contents, `attach:${reason}`);
      };

      app.on('web-contents-created', (_event, contents) => {
        attachToContents(contents, 'created');
      });

      for (const contents of webContents.getAllWebContents()) {
        attachToContents(contents, 'existing');
      }
    });
  }).catch((error) => {
    writeLog(`whenReady rejected: ${error && error.stack ? error.stack : error}`);
    throw error;
  });
}

module.exports = { install };
