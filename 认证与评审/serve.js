/* ============================================================
 * 飞书项目交付物导出 · 本地落盘服务
 * ------------------------------------------------------------
 * 作用：把浏览器里抓到的附件字节，直接写到本机磁盘
 *       （绕开浏览器「下载前询问保存位置」和内存限制）
 * 用法：node serve.js
 *      默认写到  E:\export\交付物备份
 * 端口：8900
 *
 * 环境变量：
 *   EXPORT_ROOT   落盘根目录
 *   EXPORT_PORT   监听端口
 *
 * 接口：
 *   GET  /ping                        探活
 *   GET  /stat                        统计（文件数 / 字节 / 根目录）
 *   GET  /exists?p=<相对路径>          该文件是否已存在
 *   POST /put?p=<相对路径>[&skip=1]    写入；skip=1 时若已存在则跳过下载
 * ============================================================ */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.EXPORT_ROOT || 'E:\\export\\交付物备份';
const PORT = Number(process.env.EXPORT_PORT || 8900);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Access-Control-Max-Age': '86400'
};

function safeRel(p) {
  return String(p)
    .split('/')
    .map(s => s.replace(/[\\:*?"<>|\r\n\t]/g, '_').trim())
    .filter(s => s && s !== '.' && s !== '..')
    .join(path.sep);
}

const srv = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }

  const u = new URL(req.url, 'http://x');

  if (u.pathname === '/ping') {
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain' });
    return res.end('pong');
  }

  if (u.pathname === '/exists') {
    const rel = safeRel(decodeURIComponent(u.searchParams.get('p') || ''));
    const full = path.join(ROOT, rel);
    let ok = false;
    try { ok = fs.statSync(full).size > 0; } catch (e) { ok = false; }
    res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain' });
    return res.end(ok ? '1' : '0');
  }

  if (u.pathname === '/put' && req.method === 'POST') {
    const rel = safeRel(decodeURIComponent(u.searchParams.get('p') || ''));
    if (!rel) { res.writeHead(400, CORS); return res.end('bad path'); }
    const full = path.join(ROOT, rel);
    const skip = u.searchParams.get('skip') === '1';

    // 已幂等：文件已存在且非空 → 直接跳过，不浪费流量
    if (skip) {
      try { if (fs.statSync(full).size > 0) { res.writeHead(200, CORS); return res.end('skip'); } } catch (e) {}
    }

    fs.mkdirSync(path.dirname(full), { recursive: true });
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(chunks);
      fs.writeFileSync(full, buf);
      res.writeHead(200, { ...CORS, 'Content-Type': 'text/plain' });
      res.end(String(buf.length));
    });
    return;
  }

  if (u.pathname === '/stat') {
    let n = 0, bytes = 0;
    (function walk(d) {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f); else { n++; bytes += fs.statSync(f).size; }
      }
    })(ROOT);
    res.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ files: n, bytes, root: ROOT }));
  }

  res.writeHead(404, CORS); res.end('no');
});

fs.mkdirSync(ROOT, { recursive: true });
srv.listen(PORT, '127.0.0.1', () => console.log('落盘服务已启动: http://127.0.0.1:' + PORT, '->', ROOT));
