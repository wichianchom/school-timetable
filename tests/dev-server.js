/**
 * เซิร์ฟเวอร์ทดลองบนเครื่อง (ไม่ต้องใช้ Google)
 *   node tests/dev-server.js --sample
 * หน้าเว็บ:  http://localhost:8787   (เหมือน GitHub Pages)
 * API:       http://127.0.0.1:8788/exec (เหมือน Apps Script — คนละ origin, ตอบ 302 แล้วค่อยส่ง JSON เหมือน Google)
 * ข้อมูลอยู่ในหน่วยความจำ ปิดแล้วหาย · เข้าระบบด้วย admin / admin1234
 */
const http = require('http'), fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const WEB = Number(process.env.PORT || 8787), API = WEB + 1;
const ctx = { console, Proxy, setTimeout, JSON, Math, Date }; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'mock-gas.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8'), ctx);
ctx.Logger = { log() {} };
ctx.setup();
if (process.argv.includes('--sample')) { ctx._memo = {}; ctx.loadSampleData(); }

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (url === '/config.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'] });
    return res.end(`window.TT_CONFIG = { apiUrl: 'http://127.0.0.1:${API}/macros/s/LOCAL/exec' };`);
  }
  const file = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(WEB, () => console.log(`หน้าเว็บ: http://localhost:${WEB}`));

const results = new Map();
http.createServer((req, res) => {
  if (req.method === 'POST' && /\/exec$/.test(req.url)) {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      ctx._memo = {};
      const out = ctx.doPost({ postData: { contents: body, type: req.headers['content-type'] } }).getContent();
      const id = crypto.randomBytes(8).toString('hex');
      results.set(id, out);
      res.writeHead(302, { Location: `/echo?id=${id}`, 'Access-Control-Allow-Origin': '*' });   // Google ตอบ 302 (มี CORS header) ไป googleusercontent เสมอ
      res.end();
    });
    return;
  }
  if (req.method === 'GET' && req.url.startsWith('/echo')) {
    const id = new URL(req.url, 'http://x').searchParams.get('id');
    const out = results.get(id); results.delete(id);
    res.writeHead(out ? 200 : 404, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    return res.end(out || '{"ok":false,"error":"expired"}');
  }
  if (req.method === 'OPTIONS') { res.writeHead(405); return res.end(); }   // Apps Script ไม่รองรับ preflight
  res.writeHead(404); res.end();
}).listen(API, '127.0.0.1', () => console.log(`API: http://127.0.0.1:${API}/macros/s/LOCAL/exec`));
