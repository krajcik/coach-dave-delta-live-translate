#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

function usage() {
  console.error('Usage: node extract-asar.js <input.asar> <outputDir>');
  process.exit(1);
}

const [, , inputAsar, outputDir] = process.argv;
if (!inputAsar || !outputDir) {
  usage();
}

const blob = fs.readFileSync(inputAsar);
const headerSize = blob.readUInt32LE(12);
const header = JSON.parse(blob.subarray(16, 16 + headerSize).toString('utf8'));
const payloadOffset = blob.readUInt32LE(4) + 8;

function extractTree(node, prefix) {
  if (!node || !node.files) {
    return;
  }

  for (const [name, child] of Object.entries(node.files)) {
    const relPath = prefix ? path.join(prefix, name) : name;
    const outPath = path.join(outputDir, relPath);

    if (child.files) {
      fs.mkdirSync(outPath, { recursive: true });
      extractTree(child, relPath);
      continue;
    }

    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    if (child.unpacked) {
      continue;
    }

    const start = payloadOffset + Number(child.offset);
    const end = start + child.size;
    fs.writeFileSync(outPath, blob.subarray(start, end));
  }
}

fs.mkdirSync(outputDir, { recursive: true });
extractTree(header, '');
console.log(`Extracted ${inputAsar} -> ${outputDir}`);
