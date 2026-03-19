# Coach Dave Delta Live Translate

Live, in-app translation for the Coach Dave Delta desktop client.

This project patches the Electron shell, injects a lightweight DOM translator into the remote web app, and uses the local Codex CLI to translate UI text in the background. The original English text stays visible immediately, and translated text replaces it as soon as it is ready.

## Features

- Non-blocking translation flow
- Translation cache stored per target language
- Configurable target language
- Codex CLI model selection through environment variables
- Minimal patch footprint on the installed Electron client
- Reversible install and uninstall scripts

## How It Works

1. The installer extracts `app.asar` from the installed Coach Dave Delta client.
2. A bridge module is copied into the Electron app and required from `build/main.js`.
3. When the app opens `https://delta.coachdaveacademy.com`, the bridge injects a DOM observer.
4. Unknown English strings are sent to a local HTTP endpoint inside the Electron main process.
5. The main process queues missing strings and translates them in the background through `codex exec`.
6. Results are cached and reused on future visits.

## Requirements

- Windows
- Node.js 18+
- Codex CLI available in `PATH`
- Installed Coach Dave Delta desktop client

## Configuration

Configuration is done with environment variables.

| Variable | Default | Description |
| --- | --- | --- |
| `CDD_TRANSLATE_TO` | `Russian` | Target language name passed to the translation prompt |
| `CDD_CODEX_MODEL` | `gpt-5.4-mini` | Codex model used for translation |
| `CDD_CODEX_SANDBOX` | `danger-full-access` | Sandbox mode passed to `codex exec` |
| `CDD_TRANSLATE_CONTEXT` | `racing telemetry coaching app` | Extra prompt context for terminology |
| `CDD_TRANSLATE_URL_REGEX` | `^https://delta\\.coachdaveacademy\\.com` | URL filter for injection |
| `CDD_TRANSLATE_BATCH_SIZE` | `64` | Max background translation batch size |
| `CDD_TRANSLATE_RETRY_MS` | `15000` | Retry delay for untranslated strings in the page |
| `CDD_CODEX_COMMAND` | auto-detected | Explicit path or command for Codex CLI |
| `CDD_TRANSLATE_LOG_FILE` | auto-generated | Override bridge log file path |

## Installation

Open PowerShell and run:

```powershell
cd path\to\coach-dave-delta-live-translate
.\scripts\install.ps1
```

If you want a different target language, set it before installation:

```powershell
$env:CDD_TRANSLATE_TO = 'German'
$env:CDD_CODEX_MODEL = 'gpt-5.4-mini'
.\scripts\install.ps1
```

## Uninstall

```powershell
cd path\to\coach-dave-delta-live-translate
.\scripts\uninstall.ps1
```

## Cache and Logs

The bridge stores cache and logs under the Coach Dave Delta user data directory:

- Cache: `%APPDATA%\Coach Dave Delta\live-translate\translations.<language>.json`
- Log: `%APPDATA%\Coach Dave Delta\live-translate\bridge.log`

Example:

```text
C:\Users\<user>\AppData\Roaming\Coach Dave Delta\live-translate
```

## Notes

- The app remains responsive because translation is queued and processed asynchronously.
- English text is shown immediately. Translated text appears after Codex finishes the background batch.
- Proper nouns, version strings, and simulator-specific identifiers may remain unchanged by design.

## Development

Validate the JavaScript files:

```powershell
npm run check
```

## Publishing

Recommended repository name:

```text
coach-dave-delta-live-translate
```

Suggested tags:

- `electron`
- `translation`
- `localization`
- `codex`
- `powershell`
- `simracing`

## Disclaimer

This project is an unofficial patch. It is not affiliated with Coach Dave Academy.
