// The local server: serves a site folder with the edit bar on, and saves every change
// straight to the files in that folder. Listens on 127.0.0.1 only.
// It answers the same address the live-site function answers, so one editor.js serves both.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyEdit, sameToken } from '../kit/netlify/functions/site-editor.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const KIT = path.join(REPO, 'kit');
export const DEMO = path.join(REPO, 'demo', 'site');
export const PRACTICE = path.join(REPO, 'practice-site');
export const PORT = 4761;
export const ENDPOINT = '/.netlify/functions/site-editor';
export const LOCAL_MAX_BYTES = 25 * 1024 * 1024;
const NAME = 'site-editor-kit';
const MAX_BODY = 40 * 1024 * 1024;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.pdf': 'application/pdf', '.webmanifest': 'application/manifest+json'
};

// The full path of a file inside root, or an error. Nothing outside root is ever read or written:
// no "..", no hidden files, and no link that points out of the folder.
export function inside(root, rel) {
  const base = fs.realpathSync(root);
  if (typeof rel !== 'string' || rel.includes('\0') || rel.includes('\\')) throw new Error('That path is not allowed.');
  const parts = rel.split('/').filter(Boolean);
  if (parts.some((p) => p === '..' || p.startsWith('.'))) throw new Error('That path is not allowed.');
  const full = path.resolve(base, ...parts);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error('That path is outside the site folder.');
  // Follow links on the part of the path that exists already.
  let probe = full;
  while (!fs.existsSync(probe)) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  if (real !== base && !real.startsWith(base + path.sep)) throw new Error('That path is outside the site folder.');
  return full;
}

// The site as a folder on disk.
export function localIo(root) {
  return {
    local: true,
    maxBytes: LOCAL_MAX_BYTES,
    async read(rel) {
      const file = inside(root, rel);
      return fs.existsSync(file) && fs.statSync(file).isFile() ? fs.readFileSync(file, 'utf8') : null;
    },
    async write(files) {
      const ready = files.map((f) => ({ file: inside(root, f.path), data: f.base64 !== undefined ? Buffer.from(f.base64, 'base64') : f.text }));
      for (const { file, data } of ready) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, file);
      }
    }
  };
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Switches the editor on for a page as it is served. The file on disk is left alone.
export function withEditor(html, token) {
  const flag = `<script>window.__siteEditorLocal=${JSON.stringify(token)}</script>`;
  let out = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => `${flag}</head>`) : flag + html;
  if (!/<script\b[^>]*\bsrc=["'][^"']*editor\.js["']/i.test(out)) {
    const tag = '<script src="/editor.js" defer></script>';
    out = /<\/body>/i.test(out) ? out.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${tag}</body>`) : out + tag;
  }
  return out;
}

function findFile(root, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return null; }
  let file;
  try { file = inside(root, rel); } catch { return null; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file) && !path.extname(file) && fs.existsSync(`${file}.html`)) file = `${file}.html`;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

export function createServer(root, token = crypto.randomBytes(24).toString('hex')) {
  const io = localIo(root);
  const server = http.createServer(async (req, res) => {
    try {
      // Only this computer's own browser, asking for localhost, gets an answer.
      const host = String(req.headers.host || '').replace(/:\d+$/, '');
      if (host !== 'localhost' && host !== '127.0.0.1') return send(res, 403, { ok: false, error: 'Local use only.' });
      const url = new URL(req.url, 'http://127.0.0.1');

      if (url.pathname === '/__site-editor/ping') return send(res, 200, { name: NAME, root: fs.realpathSync(root) });

      if (url.pathname === ENDPOINT) {
        if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'POST only.' });
        if (!String(req.headers['content-type'] || '').includes('application/json')) return send(res, 415, { ok: false, error: 'JSON only.' });
        const origin = req.headers.origin;
        if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return send(res, 403, { ok: false, error: 'Local use only.' });
        let body;
        try { body = JSON.parse(await readBody(req)); } catch { return send(res, 400, { ok: false, error: 'The request was not JSON.' }); }
        if (!sameToken(body.token, token)) return send(res, 403, { ok: false, error: 'Reload the page and try again.' });
        let out;
        try { out = await applyEdit(body, io); } catch (e) { out = { status: 400, json: { ok: false, error: e.message } }; }
        return send(res, out.status, out.json);
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { ok: false, error: 'Not allowed.' });
      if (url.pathname === '/editor.js') return send(res, 200, fs.readFileSync(path.join(KIT, 'editor.js')), TYPES['.js']);
      const file = findFile(root, url.pathname);
      if (!file) return send(res, 404, 'Not found.', 'text/plain; charset=utf-8');
      const ext = path.extname(file).toLowerCase();
      if (ext === '.html' || ext === '.htm') return send(res, 200, withEditor(fs.readFileSync(file, 'utf8'), token), TYPES['.html']);
      return send(res, 200, fs.readFileSync(file), TYPES[ext] || 'application/octet-stream');
    } catch (e) {
      return send(res, 500, { ok: false, error: e.message });
    }
  });
  server.editToken = token;
  return server;
}

export function listen(root, port = PORT) {
  return new Promise((resolve, reject) => {
    const server = createServer(root);
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

// 'same' (this kit, serving this folder), 'other' (anything else on the port), or false.
export async function running(root, port = PORT) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/__site-editor/ping`, { signal: AbortSignal.timeout(1500) });
    const j = r.ok ? await r.json().catch(() => ({})) : {};
    return j.name === NAME && j.root === fs.realpathSync(root) ? 'same' : 'other';
  } catch {
    return false;
  }
}

// The practice copy of the sample site. Edits land here, so the sample itself stays as shipped.
export function practiceSite({ fresh = false } = {}) {
  if (fresh) fs.rmSync(PRACTICE, { recursive: true, force: true });
  if (!fs.existsSync(PRACTICE)) fs.cpSync(DEMO, PRACTICE, { recursive: true });
  return PRACTICE;
}
