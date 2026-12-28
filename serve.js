// Minimal static server for the app: no dependencies, so `npm test` works on any machine with Node.
const http = require('http');
const fs = require('fs');
const path = require('path');

// SERVE_ROOT serves the built site in _site instead of the sources; PORT keeps two servers apart.
const root = process.env.SERVE_ROOT ? path.join(__dirname, process.env.SERVE_ROOT) : __dirname;
const port = Number(process.env.PORT || 4173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
};

http
  .createServer((req, res) => {
    const url = decodeURIComponent(String(req.url || '/').split('?')[0]);
    const file = path.join(root, url === '/' ? 'index.html' : url);
    if (!file.startsWith(root)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    fs.readFile(file, (err, buf) => {
      if (err) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found');
        return;
      }
      res.writeHead(200, {
        'content-type': types[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(buf);
    });
  })
  .listen(port, '127.0.0.1', () => {
    console.log('serving ' + root + ' on http://127.0.0.1:' + port);
  });
