// Builds the site GitHub Pages publishes into _site: the app's own HTML, CSS and JavaScript are
// minified, and every other file is copied byte for byte. The repository keeps the readable
// sources; the deploy workflow publishes _site and nothing else.
//
// The published site used to be built by Jekyll from the repository root, which turned each
// markdown file into an .html page. This build keeps those addresses working by rendering the same
// markdown into the same .html names.
const fs = require('fs');
const path = require('path');
const { minify } = require('html-minifier-terser');
const { marked } = require('marked');

const root = path.join(__dirname, '..');
const out = path.join(root, '_site');

// Files and folders the published site serves, at the path they have in the repository. The
// service worker and the icons are already small and must stay exactly as written; docs/ holds the
// Arabic guide PDF and the screenshots GUIDE.md shows.
const copies = [
  'app.js',
  'analytics.js',
  'sync.js',
  'sw.js',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'apple-touch-icon.png',
  'google054d9c1d86b48f02.html',
];

// Markdown pages: rendered to the .html address Jekyll used to publish them at.
const pages = ['README.md', 'GUIDE.md', 'PRIVACY.md', 'TERMS.md', 'CHANGELOG.md'];

// Conservative on purpose: the app's text is Arabic, so a single space between words stays a
// single space. Inline event handlers keep their names because terser does not rename top-level
// functions, and attribute quotes stay because the inline scripts read attributes as written.
const minifyOptions = {
  collapseWhitespace: 'conservative',
  removeComments: true,
  minifyCSS: true,
  minifyJS: true,
  removeRedundantAttributes: true,
  useShortDoctype: true,
  keepClosingSlash: true,
};

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else fs.copyFileSync(src, dst);
  }
}

function page(title, body) {
  return (
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' +
    title +
    '</title><style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;line-height:1.75;' +
    'max-width:44rem;margin:0 auto;padding:1.25rem;color:#132522;background:#f4f7f6}' +
    'a{color:#087f72}img{max-width:100%;height:auto;border-radius:12px}' +
    'pre{overflow:auto;background:#fff;padding:.75rem;border-radius:12px}' +
    'code{background:#fff;padding:0 .25rem;border-radius:6px}</style></head><body>' +
    body +
    '</body></html>'
  );
}

function renderPage(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const heading = source.match(/^#\s+(.+)$/m);
  const title = heading ? heading[1].trim() : file.replace(/\.md$/, '');
  const name = file.replace(/\.md$/, '.html');
  fs.writeFileSync(path.join(out, name), page(title, marked.parse(source)));
  return name;
}

async function main() {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  for (const file of copies) {
    fs.copyFileSync(path.join(root, file), path.join(out, file));
  }
  copyDir(path.join(root, 'docs'), path.join(out, 'docs'));
  /* The .md sources stay reachable as well, at the addresses the site already serves. */
  for (const file of pages) {
    fs.copyFileSync(path.join(root, file), path.join(out, file));
    renderPage(file);
  }

  const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const minified = await minify(source, minifyOptions);
  fs.writeFileSync(path.join(out, 'index.html'), minified);

  const kb = (n) => (n / 1024).toFixed(1) + ' KB';
  console.log(
    'index.html ' + kb(Buffer.byteLength(source)) + ' -> ' + kb(Buffer.byteLength(minified))
  );
  console.log('copied ' + copies.length + ' files and docs/, rendered ' + pages.length + ' pages');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
