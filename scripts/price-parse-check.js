'use strict';

const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
// The app's own code is a file of its own next to the page; the page's inline blocks are still read
// too, so the check follows the price parser wherever it is written.
const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');

// Pull out every inline <script> body by walking the string, so the file needs no
// HTML parser (and no regex that looks like one).
function inlineScriptBodies(source) {
  const bodies = [];
  const open = '<script';
  const close = '</script';
  let from = 0;
  for (;;) {
    const start = source.indexOf(open, from);
    if (start === -1) return bodies;
    const tagEnd = source.indexOf('>', start);
    if (tagEnd === -1) return bodies;
    const end = source.indexOf(close, tagEnd);
    if (end === -1) return bodies;
    bodies.push(source.slice(tagEnd + 1, end));
    from = end + close.length;
  }
}

const inlineScripts = [app].concat(inlineScriptBodies(html));
const largeInlineScript = inlineScripts.find(
  (source) =>
    /\bfunction\s+parsePrice\s*\(/.test(source) && /\bfunction\s+trimPrice\s*\(/.test(source)
);

function extractFunction(source, name) {
  const declaration = new RegExp(`\\bfunction\\s+${name}\\s*\\(`, 'g');
  const match = declaration.exec(source);
  if (!match) throw new Error(`Could not find function ${name}()`);

  let openParen = source.indexOf('(', match.index);
  let braces = 0;
  let state = 'code';
  let escaped = false;
  let bodyStarted = false;

  for (let i = openParen; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];

    if (state === 'line-comment') {
      if (c === '\n') state = 'code';
      continue;
    }
    if (state === 'block-comment') {
      if (c === '*' && next === '/') {
        state = 'code';
        i++;
      }
      continue;
    }
    if (state === 'single' || state === 'double' || state === 'template') {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (c === '\\') {
        escaped = true;
        continue;
      }
      if (
        (state === 'single' && c === "'") ||
        (state === 'double' && c === '"') ||
        (state === 'template' && c === '`')
      )
        state = 'code';
      continue;
    }

    if (c === '/' && next === '/') {
      state = 'line-comment';
      i++;
      continue;
    }
    if (c === '/' && next === '*') {
      state = 'block-comment';
      i++;
      continue;
    }
    if (c === "'") {
      state = 'single';
      continue;
    }
    if (c === '"') {
      state = 'double';
      continue;
    }
    if (c === '`') {
      state = 'template';
      continue;
    } else if (c === '{') {
      braces++;
      bodyStarted = true;
    } else if (c === '}' && bodyStarted && --braces === 0) return source.slice(match.index, i + 1);
  }
  throw new Error(`Could not find the end of function ${name}()`);
}

let checks;
try {
  if (!largeInlineScript) throw new Error('Could not find both functions in the app script');
  const parsePriceSource = extractFunction(largeInlineScript, 'parsePrice');
  const trimPriceSource = extractFunction(largeInlineScript, 'trimPrice');
  const parsePrice = new Function(
    'AR_D',
    'FA_D',
    `${trimPriceSource}\n${parsePriceSource}\nreturn parsePrice;`
  )('٠١٢٣٤٥٦٧٨٩', '۰۱۲۳۴۵۶۷۸۹');

  checks = [
    ["parsePrice('12,5') === '12.5'", () => parsePrice('12,5') === '12.5'],
    ["parsePrice('12.5') === '12.5'", () => parsePrice('12.5') === '12.5'],
    ["parsePrice('1,250') === '1250'", () => parsePrice('1,250') === '1250'],
    ["parsePrice('1.250') === '1250'", () => parsePrice('1.250') === '1250'],
    ["parsePrice('12\\u066b5') === '12.5'", () => parsePrice('12\u066b5') === '12.5'],
    ["parsePrice('') === ''", () => parsePrice('') === ''],
  ];
} catch (error) {
  checks = [[`setup: ${error.message}`, () => false]];
}

let failed = false;
for (const [label, check] of checks) {
  let passed;
  try {
    passed = check();
  } catch {
    passed = false;
  }
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) failed = true;
}
if (failed) process.exit(1);
