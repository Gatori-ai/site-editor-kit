// Site Editor Kit: the save function for a live site.
// One file. It checks the edit password, then saves a change to words, a picture,
// a video or a color as one commit to the site's own GitHub repository.
// The host sees the commit and publishes the site again.
//
// Settings, entered by the site owner in the host's dashboard (never in a file):
//   EDIT_TOKEN     the edit password, 16 characters or more
//   GITHUB_TOKEN   a GitHub token that can read and write this one repository's contents
//   GITHUB_REPO    owner/name
//   GITHUB_BRANCH  optional, main when missing
//   SITE_DIR       optional, the folder inside the repository that holds the pages
//
// The same rules run on your own computer: the local server in src/server.mjs
// imports applyEdit from this file and saves to disk.
import crypto from 'node:crypto';

export const HOSTED_MAX_BYTES = 4 * 1024 * 1024; // the host accepts requests up to about 6 MB
export const MIN_PASSWORD = 16;
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'];
const MEDIA_ATTRS = ['src', 'poster', 'bg'];
const SAFE_KEY = /^[a-zA-Z0-9_-]{1,80}$/;
const SAFE_FILENAME = /^edit-[a-zA-Z0-9_-]{1,100}\.(jpg|png|webp|gif|mp4|webm|quicktime|mov)$/;
const SAFE_CSS_VALUE = /^[a-zA-Z0-9\s(),.:/_'#%-]+$/;
const SAFE_VARIABLE = /^--[a-zA-Z0-9_-]+$/;
const SAFE_COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+\s*)?\)|hsla?\(\s*[\d.]+\s*,\s*[\d.]+%\s*,\s*[\d.]+%\s*(,\s*[\d.]+\s*)?\))$/;
const UNSAFE_CONTENT = /<\s*\/?\s*(script|style|iframe|object|embed|link|meta|base)\b/i;
const MAX_TEXT = 20000;

// A path inside the site, or null. Letters, digits, dots, dashes, underscores and
// forward slashes only. No "..", no hidden files, no leading slash left in place.
export function safePath(input, extensions) {
  if (typeof input !== 'string') return null;
  const p = input.replace(/^\/+/, '');
  if (!p || p.length > 300 || !/^[a-zA-Z0-9._/-]+$/.test(p)) return null;
  if (p.split('/').some((part) => !part || part.startsWith('.'))) return null;
  return extensions.some((ext) => p.toLowerCase().endsWith(ext)) ? p : null;
}

export function sameToken(given, expected) {
  if (typeof given !== 'string' || typeof expected !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

// Replaces what sits inside the element tagged data-editable="key".
// Counts nested tags of the same name, so <p>one <em>two</em> three</p> stays whole.
export function replaceInner(html, key, content) {
  const open = new RegExp(`<([a-zA-Z][a-zA-Z0-9-]*)\\b[^>]*?\\sdata-editable="${key}"[^>]*>`).exec(html);
  if (!open) return null;
  const start = open.index + open[0].length;
  const scan = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, 'gi');
  scan.lastIndex = start;
  let depth = 1;
  let t;
  while ((t = scan.exec(html))) {
    if (t[1]) depth--;
    else if (!t[0].endsWith('/>')) depth++;
    if (depth === 0) return html.slice(0, start) + content + html.slice(t.index);
  }
  return null;
}

// Points the element tagged data-editable-media="key" at a new file.
// attr is src, poster, or bg (an inline background-image).
export function spliceMedia(html, key, attr, value) {
  const m = new RegExp(`<[a-zA-Z][a-zA-Z0-9-]*\\b[^>]*?\\sdata-editable-media="${key}"[^>]*>`).exec(html);
  if (!m) return null;
  const tag = attr === 'bg' ? setBackground(m[0], value) : setAttr(m[0], attr, value);
  return html.slice(0, m.index) + tag + html.slice(m.index + m[0].length);
}

function setAttr(tag, name, value) {
  const re = new RegExp(`(\\s${name}=")([^"]*)(")`);
  if (re.test(tag)) return tag.replace(re, (_, a, _old, c) => a + value + c);
  return tag.replace(/\s*\/?>$/, (end) => ` ${name}="${value}"${end.trim() === '/>' ? ' />' : '>'}`);
}

function setBackground(tag, cssValue) {
  const re = /(\sstyle=")([^"]*)(")/;
  const m = tag.match(re);
  if (!m) return tag.replace(/\s*\/?>$/, () => ` style="background-image:${cssValue}">`);
  const style = /background-image\s*:/.test(m[2])
    ? m[2].replace(/background-image\s*:\s*[^;]*/, () => `background-image:${cssValue}`)
    : `${m[2].replace(/;?\s*$/, '')};background-image:${cssValue}`;
  return tag.replace(re, (_, a, _old, c) => a + style + c);
}

// Sets each --variable inside the first :root { } block of a stylesheet (or of a page's own <style>).
export function spliceRoot(css, changes) {
  const m = /:root\s*{([^}]*)}/.exec(css);
  if (!m) return null;
  let block = m[1];
  for (const { variable, value } of changes) {
    const decl = new RegExp(`(${variable}\\s*:\\s*)[^;}]+`);
    block = decl.test(block)
      ? block.replace(decl, (_, a) => a + value)
      : `${block.replace(/\s*$/, '')}\n  ${variable}: ${value};\n`;
  }
  return `${css.slice(0, m.index)}:root {${block}}${css.slice(m.index + m[0].length)}`;
}

const fail = (status, error) => ({ status, json: { ok: false, error } });

// A page asked for as about.html may live at about/index.html.
async function readPage(io, page) {
  const text = await io.read(page);
  if (text !== null || page.endsWith('index.html')) return { page, text };
  const alt = page.replace(/\.html$/, '/index.html');
  const altText = await io.read(alt);
  return altText === null ? { page, text: null } : { page: alt, text: altText };
}

// One edit. io is where the site lives: { local, maxBytes, read(path), write(files, message) }.
// The caller has already checked the password.
export async function applyEdit(body, io) {
  const action = body && body.action;

  if (action === 'auth') return { status: 200, json: { ok: true, local: !!io.local, maxBytes: io.maxBytes } };

  if (action === 'text') {
    const wanted = safePath(body.page || 'index.html', ['.html', '.htm']);
    if (!wanted) return fail(400, 'That page name is not allowed.');
    if (!Array.isArray(body.changes) || !body.changes.length) return fail(400, 'No changes were sent.');
    const { page, text } = await readPage(io, wanted);
    if (text === null) return fail(404, `${wanted} was not found in the site.`);
    let html = text;
    for (const change of body.changes) {
      if (!change || !SAFE_KEY.test(change.key || '') || typeof change.content !== 'string') return fail(400, 'A change is missing its name or its words.');
      if (change.content.length > MAX_TEXT) return fail(400, `"${change.key}" is too long to save.`);
      if (UNSAFE_CONTENT.test(change.content)) return fail(400, `"${change.key}" holds code the editor does not save.`);
      const next = replaceInner(html, change.key, change.content);
      if (next === null) return fail(400, `data-editable="${change.key}" was not found in ${page}.`);
      html = next;
    }
    await io.write([{ path: page, text: html }], `[editor] Update words on ${page}`);
    return { status: 200, json: { ok: true, local: !!io.local, page } };
  }

  if (action === 'media') {
    const wanted = safePath(body.page || 'index.html', ['.html', '.htm']);
    if (!wanted) return fail(400, 'That page name is not allowed.');
    if (!SAFE_KEY.test(body.key || '')) return fail(400, 'That picture has no usable name.');
    if (!MEDIA_ATTRS.includes(body.attr)) return fail(400, 'That kind of picture slot is not supported.');
    if (!MEDIA_TYPES.includes(body.contentType)) return fail(400, 'Use a JPG, PNG, WebP or GIF picture, or an MP4, WebM or MOV video.');
    if (!SAFE_FILENAME.test(body.filename || '')) return fail(400, 'That file name is not allowed.');
    if (typeof body.dataBase64 !== 'string' || !body.dataBase64.length) return fail(400, 'The file arrived empty.');
    if (body.attr === 'bg' && (typeof body.cssValue !== 'string' || !SAFE_CSS_VALUE.test(body.cssValue))) return fail(400, 'That background could not be saved.');
    const bytes = Buffer.from(body.dataBase64, 'base64');
    if (!bytes.length) return fail(400, 'The file arrived empty.');
    if (bytes.length > io.maxBytes) return fail(400, `That file is too large. The limit here is ${Math.floor(io.maxBytes / 1024 / 1024)} MB.`);
    const { page, text } = await readPage(io, wanted);
    if (text === null) return fail(404, `${wanted} was not found in the site.`);
    const assetPath = `assets/${body.filename}`;
    const html = spliceMedia(text, body.key, body.attr, body.attr === 'bg' ? body.cssValue : `/${assetPath}`);
    if (html === null) return fail(400, `data-editable-media="${body.key}" was not found in ${page}.`);
    await io.write([{ path: assetPath, base64: body.dataBase64 }, { path: page, text: html }], `[editor] Replace ${body.key} on ${page}`);
    return { status: 200, json: { ok: true, local: !!io.local, path: assetPath } };
  }

  if (action === 'colors') {
    const sheet = safePath(body.stylesheet || 'styles.css', ['.css', '.html', '.htm']);
    if (!sheet) return fail(400, 'That stylesheet name is not allowed.');
    const changes = (Array.isArray(body.changes) ? body.changes : [])
      .map((c) => ({ variable: c && c.variable, value: String((c && c.value) || '').trim() }))
      .filter((c) => SAFE_VARIABLE.test(c.variable || '') && SAFE_COLOR.test(c.value));
    if (!changes.length) return fail(400, 'No usable color was sent.');
    const css = await io.read(sheet);
    if (css === null) return fail(404, `${sheet} was not found in the site.`);
    const next = spliceRoot(css, changes);
    if (next === null) return fail(400, `${sheet} has no :root block to hold the colors.`);
    await io.write([{ path: sheet, text: next }], `[editor] Update colors in ${sheet}`);
    return { status: 200, json: { ok: true, local: !!io.local } };
  }

  return fail(400, 'Unknown action.');
}

// The site as a GitHub repository. Every save is one commit.
export function githubIo(env, fetchImpl = fetch) {
  const repo = env.GITHUB_REPO;
  const branch = env.GITHUB_BRANCH || 'main';
  const dir = (env.SITE_DIR || '').replace(/^[./]+|\/+$/g, '');
  const full = (p) => (dir ? `${dir}/${p}` : p);
  const api = `https://api.github.com/repos/${repo}`;
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'site-editor-kit'
  };
  async function call(method, url, body, accept = 'application/vnd.github+json') {
    const res = await fetchImpl(url, {
      method,
      headers: { ...headers, Accept: accept, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    return res;
  }
  async function json(method, url, body) {
    const res = await call(method, url, body);
    if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${method} ${url.replace(api, '')}`);
    return res.json();
  }
  return {
    local: false,
    maxBytes: HOSTED_MAX_BYTES,
    async read(p) {
      const res = await call('GET', `${api}/contents/${full(p)}?ref=${encodeURIComponent(branch)}`, null, 'application/vnd.github.raw+json');
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`GitHub answered ${res.status} when reading ${p}`);
      return res.text();
    },
    async write(files, message) {
      const head = await json('GET', `${api}/commits/${encodeURIComponent(branch)}`);
      const tree = [];
      for (const f of files) {
        const blob = await json('POST', `${api}/git/blobs`, f.base64 !== undefined
          ? { content: f.base64, encoding: 'base64' }
          : { content: f.text, encoding: 'utf-8' });
        tree.push({ path: full(f.path), mode: '100644', type: 'blob', sha: blob.sha });
      }
      const newTree = await json('POST', `${api}/git/trees`, { base_tree: head.commit.tree.sha, tree });
      const commit = await json('POST', `${api}/git/commits`, { message, tree: newTree.sha, parents: [head.sha] });
      await json('PATCH', `${api}/git/refs/heads/${branch}`, { sha: commit.sha });
    }
  };
}

function reply(status, json) {
  return { statusCode: status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(json) };
}

// env and fetchImpl are parameters so the tests can run this without a host or a network.
export async function handle(event, env = process.env, fetchImpl = fetch) {
  if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'POST only.' });
  let body;
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { ok: false, error: 'The request was not JSON.' }); }

  const password = env.EDIT_TOKEN || '';
  const configured = {
    editPassword: password.length >= MIN_PASSWORD,
    githubToken: !!env.GITHUB_TOKEN,
    repository: /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO || '')
  };
  // Says which settings are present, never what they hold. Needs no password.
  if (body.action === 'status') return reply(200, { ok: true, configured, ready: Object.values(configured).every(Boolean) });

  if (!configured.editPassword || !sameToken(body.token, password)) {
    // The page asks "auth" on every visit with ?edit=. A wrong password is a quiet no.
    return body.action === 'auth' ? reply(200, { ok: false }) : reply(403, { ok: false, error: 'That edit link is not valid.' });
  }
  if (!configured.githubToken || !configured.repository) return reply(500, { ok: false, error: 'The site settings are not complete yet.' });

  try {
    const out = await applyEdit(body, githubIo(env, fetchImpl));
    return reply(out.status, out.json);
  } catch (e) {
    console.error('[site-editor]', e.message);
    return reply(502, { ok: false, error: 'The change could not be saved to the repository. Nothing was changed.' });
  }
}

export const handler = (event) => handle(event);
