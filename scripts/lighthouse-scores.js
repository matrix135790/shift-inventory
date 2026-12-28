// Prints what the last Lighthouse CI run measured, so the numbers are in the CI log and not only
// inside the report files. Reads the reports lhci wrote to ./lighthouse-reports.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'lighthouse-reports');
if (!fs.existsSync(dir)) {
  console.log('no lighthouse-reports directory: nothing to print');
  process.exit(0);
}

const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.report.json'))
  .sort();

if (!files.length) {
  console.log('no Lighthouse reports found in ' + dir);
  process.exit(0);
}

for (const file of files) {
  const r = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  const score = (id) => {
    const c = r.categories && r.categories[id];
    return c && typeof c.score === 'number' ? c.score.toFixed(2) : 'n/a';
  };
  const metric = (id) => {
    const a = r.audits && r.audits[id];
    return a && a.displayValue ? a.displayValue : 'n/a';
  };
  console.log(
    [
      file,
      'performance ' + score('performance'),
      'accessibility ' + score('accessibility'),
      'best-practices ' + score('best-practices'),
      'LCP ' + metric('largest-contentful-paint'),
      'TBT ' + metric('total-blocking-time'),
      'CLS ' + metric('cumulative-layout-shift'),
      'weight ' + metric('total-byte-weight'),
    ].join(' | ')
  );
}
