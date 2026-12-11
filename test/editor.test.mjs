import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { REPO, DEMO, ENDPOINT, createServer, inside, localIo, withEditor } from '../src/server.mjs';
import { planTags, tagFile, checkFile, parse, pages } from '../src/tag.mjs';
import { applyEdit, handle, replaceInner, spliceMedia, spliceRoot, safePath, sameToken, HOSTED_MAX_BYTES } from '../kit/netlify/functions/site-editor.mjs';

// Every test writes inside its own folder under the system temp folder.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'site-editor-test-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));
let n = 0;
const copyOfDemo = () => { const dir = path.join(scratch, `site-${++n}`); fs.cpSync(DEMO, dir, { recursive: true }); return dir; };
const emptyDir = () => { const dir = path.join(scratch, `dir-${++n}`); fs.mkdirSync(dir); return dir; };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const cli = (...args) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'editor.mjs'), ...args], { encoding: 'utf8' });

async function serve(root) {
  const server = createServer(root, 'test-token');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body, headers = {}) => fetch(base + ENDPOINT, {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ token: 'test-token', ...body })
  }).then(async (r) => ({ status: r.status, json: await r.json() }));
  return { base, post, close: () => new Promise((r) => server.close(r)) };
}

// ---------------------------------------------------------------- the local save address

test('the local server serves the page with the editor switched on and leaves the file alone', async () => {
  const root = copyOfDemo();
  const before = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const s = await serve(root);
  try {
    const html = await (await fetch(`${s.base}/`)).text();
    assert.match(html, /window\.__siteEditorLocal="test-token"/);
    assert.match(html, /data-editable="hero-headline"/);
    const js = await fetch(`${s.base}/editor.js`);
    assert.equal(js.status, 200);
    assert.match(await js.text(), /Site Editor Kit/);
    assert.equal((await fetch(`${s.base}/assets/hero.svg`)).headers.get('content-type'), 'image/svg+xml');
    assert.deepEqual((await s.post({ action: 'auth' })).json, { ok: true, local: true, maxBytes: 25 * 1024 * 1024 });
    assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), before);
  } finally { await s.close(); }
});

test('a page with no editor.js line gets one while it is served', () => {
  const out = withEditor('<html><head></head><body><p>Hi</p></body></html>', 'abc');
  assert.match(out, /__siteEditorLocal="abc"<\/script><\/head>/);
  assert.match(out, /<script src="\/editor\.js" defer><\/script><\/body>/);
  assert.equal(withEditor(out, 'abc').match(/editor\.js/g).length, 1);
});

test('saving words writes them into the page on disk', async () => {
  const root = copyOfDemo();
  const s = await serve(root);
  try {
    const r = await s.post({ action: 'text', page: 'index.html', changes: [
      { key: 'hero-headline', content: 'Breathe out. Then decide.' },
      { key: 'offer-2-title', content: '<em>Steady</em>, the six-week course' }
    ] });
    assert.deepEqual(r.json, { ok: true, local: true, page: 'index.html' });
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.match(html, /<h1 data-editable="hero-headline">Breathe out\. Then decide\.<\/h1>/);
    assert.match(html, /<h3 data-editable="offer-2-title"><em>Steady<\/em>, the six-week course<\/h3>/);
    assert.match(html, /data-editable="hero-subhead">Breathwork for busy/, 'the rest of the page is untouched');
    assert.doesNotMatch(html, /__siteEditorLocal/);
  } finally { await s.close(); }
});

test('a save for a name that is not on the page changes nothing and says so', async () => {
  const root = copyOfDemo();
  const before = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const s = await serve(root);
  try {
    const r = await s.post({ action: 'text', page: 'index.html', changes: [{ key: 'hero-headline', content: 'New' }, { key: 'no-such', content: 'x' }] });
    assert.equal(r.status, 400);
    assert.match(r.json.error, /data-editable="no-such" was not found/);
    assert.match((await s.post({ action: 'text', page: 'index.html', changes: [{ key: 'hero-headline', content: '<script>alert(1)</script>' }] })).json.error, /code/);
    assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), before);
  } finally { await s.close(); }
});

test('saving a picture writes the file into assets and points the page at it', async () => {
  const root = copyOfDemo();
  const s = await serve(root);
  try {
    const r = await s.post({ action: 'media', page: 'index.html', key: 'hero-image', attr: 'src', filename: 'edit-hero-image-1.png', contentType: 'image/png', dataBase64: PNG });
    assert.deepEqual(r.json, { ok: true, local: true, path: 'assets/edit-hero-image-1.png' });
    assert.deepEqual(fs.readFileSync(path.join(root, 'assets', 'edit-hero-image-1.png')), Buffer.from(PNG, 'base64'));
    assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /<img data-editable-media="hero-image" src="\/assets\/edit-hero-image-1\.png" alt="Morning sun over calm water">/);
    assert.equal((await fetch(`${s.base}/assets/edit-hero-image-1.png`)).status, 200);
  } finally { await s.close(); }
});

test('saving a background keeps the tint and swaps the picture', async () => {
  const root = copyOfDemo();
  const s = await serve(root);
  try {
    const cssValue = "linear-gradient(rgba(31, 59, 58, 0.45), rgba(31, 59, 58, 0.8)), url('/assets/edit-retreat-background-2.png')";
    const r = await s.post({ action: 'media', page: 'index.html', key: 'retreat-background', attr: 'bg', filename: 'edit-retreat-background-2.png', contentType: 'image/png', dataBase64: PNG, cssValue });
    assert.equal(r.json.ok, true);
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert.ok(html.includes(`data-editable-media="retreat-background" style="background-image:${cssValue}"`));
    const bad = await s.post({ action: 'media', page: 'index.html', key: 'retreat-background', attr: 'bg', filename: 'edit-x-3.png', contentType: 'image/png', dataBase64: PNG, cssValue: 'url(x)";color:red' });
    assert.equal(bad.status, 400);
  } finally { await s.close(); }
});

test('a picture save refuses odd file types and names', async () => {
  const root = copyOfDemo();
  const s = await serve(root);
  try {
    const good = { action: 'media', page: 'index.html', key: 'hero-image', attr: 'src', filename: 'edit-hero-image-1.png', contentType: 'image/png', dataBase64: PNG };
    assert.equal((await s.post({ ...good, contentType: 'text/html' })).status, 400);
    assert.equal((await s.post({ ...good, filename: '../edit-hero.png' })).status, 400);
    assert.equal((await s.post({ ...good, filename: 'edit-hero.html' })).status, 400);
    assert.equal((await s.post({ ...good, key: 'nope' })).status, 400);
    assert.deepEqual(fs.readdirSync(path.join(root, 'assets')).sort(), fs.readdirSync(path.join(DEMO, 'assets')).sort());
  } finally { await s.close(); }
});

test('saving a color rewrites the variable in the stylesheet', async () => {
  const root = copyOfDemo();
  const s = await serve(root);
  try {
    const r = await s.post({ action: 'colors', stylesheet: 'styles.css', changes: [{ variable: '--ember', value: '#1d6fb8' }, { variable: '--new-one', value: '#abcdef' }] });
    assert.deepEqual(r.json, { ok: true, local: true });
    const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
    assert.match(css, /--ember: #1d6fb8;/);
    assert.match(css, /--new-one: #abcdef;/);
    assert.match(css, /--paper: #F4EEE4;/);
    assert.match(css, /\.btn \{/, 'the rest of the stylesheet is untouched');
    assert.equal((await s.post({ action: 'colors', stylesheet: 'styles.css', changes: [{ variable: '--ember', value: 'red; } body { display: none' }] })).status, 400);
    assert.equal((await s.post({ action: 'colors', stylesheet: 'index.js', changes: [{ variable: '--ember', value: '#000000' }] })).status, 400);
  } finally { await s.close(); }
});

test('colors declared in the page itself are saved into the page', async () => {
  const root = emptyDir();
  fs.writeFileSync(path.join(root, 'index.html'), '<html><head><style>:root { --accent: #ff0000; }</style></head><body></body></html>');
  const out = await applyEdit({ action: 'colors', stylesheet: 'index.html', changes: [{ variable: '--accent', value: '#00ff00' }] }, localIo(root));
  assert.equal(out.json.ok, true);
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /--accent: #00ff00;/);
});

// ---------------------------------------------------------------- the guard

test('the local server only answers its own page with the right token', async () => {
  const root = copyOfDemo();
  const s = await serve(root);
  try {
    assert.equal((await s.post({ action: 'auth', token: 'wrong' })).status, 403);
    assert.equal((await s.post({ action: 'auth' }, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await s.post({ action: 'auth' }, { origin: 'http://localhost:4761' })).status, 200);
    assert.equal((await fetch(s.base + ENDPOINT, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
    const http = await import('node:http');
    const asHost = (host) => new Promise((resolve) => http.get(`${s.base}/`, { headers: { host } }, (res) => { res.resume(); resolve(res.statusCode); }));
    assert.equal(await asHost('evil.example'), 403, 'a page on another site that points its name at this computer gets nothing');
    assert.equal(await asHost('localhost:4761'), 200);
  } finally { await s.close(); }
});

test('nothing outside the served folder is read or written', async () => {
  const outer = emptyDir();
  const root = path.join(outer, 'site');
  fs.cpSync(DEMO, root, { recursive: true });
  fs.writeFileSync(path.join(outer, 'secret.html'), '<h1 data-editable="a">secret</h1>');
  fs.writeFileSync(path.join(outer, 'secret.css'), ':root { --a: #000000; }');
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, '.git', 'config'), 'private');
  const s = await serve(root);
  try {
    for (const page of ['../secret.html', '/../secret.html', 'assets/../../secret.html', '..%2Fsecret.html', '..\\secret.html', path.join(outer, 'secret.html'), '.git/x.html']) {
      const r = await s.post({ action: 'text', page, changes: [{ key: 'a', content: 'changed' }] });
      assert.ok(r.status === 400 || r.status === 404, `${page} gave ${r.status}`);
    }
    assert.equal((await s.post({ action: 'colors', stylesheet: '../secret.css', changes: [{ variable: '--a', value: '#ffffff' }] })).status, 400);
    assert.equal(fs.readFileSync(path.join(outer, 'secret.html'), 'utf8'), '<h1 data-editable="a">secret</h1>');
    assert.equal(fs.readFileSync(path.join(outer, 'secret.css'), 'utf8'), ':root { --a: #000000; }');
    // Reading: a raw request line, so nothing tidies the dots away first.
    const net = await import('node:net');
    const raw = (target) => new Promise((resolve) => {
      const sock = net.connect(Number(new URL(s.base).port), '127.0.0.1', () => sock.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
      let data = ''; sock.on('data', (d) => { data += d; }); sock.on('end', () => resolve(data));
    });
    for (const target of ['/../secret.html', '/%2e%2e/secret.html', '/assets/..%2f..%2fsecret.html', '/.git/config']) {
      const answer = await raw(target);
      assert.match(answer, /^HTTP\/1\.1 404/, target);
      assert.doesNotMatch(answer, /secret|private/);
    }
  } finally { await s.close(); }
});

test('inside() refuses every way out of the folder, links included', () => {
  const outer = emptyDir();
  const root = path.join(outer, 'site');
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(outer, 'elsewhere'));
  assert.equal(inside(root, 'a/b.html'), path.join(fs.realpathSync(root), 'a', 'b.html'));
  for (const p of ['../x.html', 'a/../../x.html', '.env', 'a/.hidden/x.html', 'a\\..\\x.html', 'x\0.html']) assert.throws(() => inside(root, p), /not allowed|outside/, p);
  let linked = true;
  try { fs.symlinkSync(path.join(outer, 'elsewhere'), path.join(root, 'out'), 'dir'); } catch { linked = false; }
  if (linked) {
    assert.throws(() => inside(root, 'out/x.html'), /outside/);
    assert.rejects(() => localIo(root).write([{ path: 'out/x.html', text: 'x' }]), /outside/);
    assert.equal(fs.existsSync(path.join(outer, 'elsewhere', 'x.html')), false);
  }
  assert.equal(safePath('../x.html', ['.html']), null);
  assert.equal(safePath('a/./x.html', ['.html']), null);
  assert.equal(safePath('a//x.html', ['.html']), null);
  assert.equal(safePath('/about/index.html', ['.html']), 'about/index.html');
  assert.equal(safePath('x.php', ['.html']), null);
});

// ---------------------------------------------------------------- the splices

test('replaceInner keeps nested tags and neighbors whole', () => {
  const html = '<div><p data-editable="a">one <em>two</em> <span>x</span></p><p data-editable="b">B</p><div data-editable="c">out <div>in</div> tail</div></div>';
  assert.equal(replaceInner(html, 'a', 'NEW'), html.replace('one <em>two</em> <span>x</span>', 'NEW'));
  assert.equal(replaceInner(html, 'c', 'NEW'), html.replace('out <div>in</div> tail', 'NEW'));
  assert.equal(replaceInner(html, 'b', 'costs $1 & $2'), html.replace('>B<', '>costs $1 & $2<'));
  assert.equal(replaceInner(html, 'zzz', 'x'), null);
  assert.equal(replaceInner('<img data-editable-media="a" src="x"><p data-editable="a">t</p>', 'a', 'N'), '<img data-editable-media="a" src="x"><p data-editable="a">N</p>');
});

test('spliceMedia sets src, poster and background', () => {
  assert.equal(spliceMedia('<img data-editable-media="a" src="old.jpg" alt="x">', 'a', 'src', '/assets/n.jpg'), '<img data-editable-media="a" src="/assets/n.jpg" alt="x">');
  assert.equal(spliceMedia('<img alt="x" data-editable-media="a" />', 'a', 'src', '/n.jpg'), '<img alt="x" data-editable-media="a" src="/n.jpg" />');
  assert.equal(spliceMedia('<video class="v" data-editable-media="a" poster="p.jpg"></video>', 'a', 'poster', '/n.jpg'), '<video class="v" data-editable-media="a" poster="/n.jpg"></video>');
  assert.equal(spliceMedia('<section class="s" data-editable-media="a">', 'a', 'bg', "url('/n.jpg')"), `<section class="s" data-editable-media="a" style="background-image:url('/n.jpg')">`);
  assert.equal(spliceMedia('<section data-editable-media="a" style="color:red">', 'a', 'bg', "url('/n.jpg')"), `<section data-editable-media="a" style="color:red;background-image:url('/n.jpg')">`);
  assert.equal(spliceMedia('<img src="x">', 'a', 'src', '/n.jpg'), null);
});

test('spliceRoot changes one variable and leaves the rest', () => {
  const css = ':root {\n  --a: #111111;\n  --b: rgb(1, 2, 3);\n}\nbody { color: var(--a); }';
  assert.equal(spliceRoot(css, [{ variable: '--a', value: '#222222' }]), css.replace('#111111', '#222222'));
  assert.match(spliceRoot(css, [{ variable: '--c', value: '#333333' }]), /--b: rgb\(1, 2, 3\);\n {2}--c: #333333;\n}/);
  assert.equal(spliceRoot(':root{--a:#111}', [{ variable: '--a', value: '#222222' }]), ':root {--a:#222222}');
  assert.equal(spliceRoot('body{}', [{ variable: '--a', value: '#222222' }]), null);
});

// ---------------------------------------------------------------- the live-site function, with GitHub played by a stub

function fakeGitHub(files) {
  const calls = [];
  const blobs = new Map();
  const commits = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const p = u.pathname.replace('/repos/maya/site', '');
    calls.push(`${init.method} ${p}`);
    assert.equal(init.headers.Authorization, 'Bearer gh-secret');
    const body = init.body ? JSON.parse(init.body) : null;
    const ok = (json, text) => ({ ok: true, status: 200, json: async () => json, text: async () => text });
    if (init.method === 'GET' && p.startsWith('/contents/')) {
      const name = p.slice('/contents/'.length);
      return name in files ? ok(null, files[name]) : { ok: false, status: 404, text: async () => '' };
    }
    if (p === '/commits/main') return ok({ sha: 'head1', commit: { tree: { sha: 'tree1' } } });
    if (p === '/git/blobs') { const sha = `blob${blobs.size + 1}`; blobs.set(sha, body); return ok({ sha }); }
    if (p === '/git/trees') { commits.push({ tree: body.tree, base: body.base_tree }); return ok({ sha: 'tree2' }); }
    if (p === '/git/commits') { commits[commits.length - 1].message = body.message; commits[commits.length - 1].parents = body.parents; return ok({ sha: 'head2' }); }
    if (p === '/git/refs/heads/main') { commits[commits.length - 1].ref = body.sha; return ok({}); }
    throw new Error(`unexpected ${init.method} ${p}`);
  };
  return { fetchImpl, calls, blobs, commits };
}

const env = { EDIT_TOKEN: 'correct-horse-battery-staple', GITHUB_TOKEN: 'gh-secret', GITHUB_REPO: 'maya/site' };
const event = (body) => ({ httpMethod: 'POST', body: JSON.stringify(body) });
const answer = async (r) => ({ status: r.statusCode, json: JSON.parse(r.body) });

test('on a live site a save becomes one commit to the repository', async () => {
  const gh = fakeGitHub({ 'index.html': fs.readFileSync(path.join(DEMO, 'index.html'), 'utf8'), 'styles.css': fs.readFileSync(path.join(DEMO, 'styles.css'), 'utf8') });
  const token = env.EDIT_TOKEN;

  let r = await answer(await handle(event({ action: 'auth', token }), env, gh.fetchImpl));
  assert.deepEqual(r.json, { ok: true, local: false, maxBytes: HOSTED_MAX_BYTES });

  r = await answer(await handle(event({ action: 'text', token, page: 'index.html', changes: [{ key: 'hero-headline', content: 'Sleep through the night.' }] }), env, gh.fetchImpl));
  assert.deepEqual(r.json, { ok: true, local: false, page: 'index.html' });
  assert.equal(gh.commits.length, 1);
  assert.deepEqual(gh.commits[0].parents, ['head1']);
  assert.equal(gh.commits[0].base, 'tree1');
  assert.equal(gh.commits[0].ref, 'head2');
  assert.equal(gh.commits[0].message, '[editor] Update words on index.html');
  assert.deepEqual(gh.commits[0].tree.map((t) => t.path), ['index.html']);
  assert.match(gh.blobs.get(gh.commits[0].tree[0].sha).content, /data-editable="hero-headline">Sleep through the night\.</);

  r = await answer(await handle(event({ action: 'media', token, page: 'index.html', key: 'about-photo', attr: 'src', filename: 'edit-about-photo-9.png', contentType: 'image/png', dataBase64: PNG }), env, gh.fetchImpl));
  assert.equal(r.json.ok, true);
  assert.deepEqual(gh.commits[1].tree.map((t) => t.path), ['assets/edit-about-photo-9.png', 'index.html']);
  assert.deepEqual(gh.blobs.get(gh.commits[1].tree[0].sha), { content: PNG, encoding: 'base64' });

  r = await answer(await handle(event({ action: 'colors', token, stylesheet: 'styles.css', changes: [{ variable: '--sage', value: '#7799aa' }] }), env, gh.fetchImpl));
  assert.equal(r.json.ok, true);
  assert.match(gh.blobs.get(gh.commits[2].tree[0].sha).content, /--sage: #7799aa;/);
});

test('on a live site the pages can sit in a folder of the repository', async () => {
  const gh = fakeGitHub({ 'public/about/index.html': '<h1 data-editable="t">Old</h1>' });
  const r = await answer(await handle(event({ action: 'text', token: env.EDIT_TOKEN, page: 'about.html', changes: [{ key: 't', content: 'New' }] }), { ...env, SITE_DIR: 'public' }, gh.fetchImpl));
  assert.deepEqual(r.json, { ok: true, local: false, page: 'about/index.html' });
  assert.deepEqual(gh.commits[0].tree.map((t) => t.path), ['public/about/index.html']);
});

test('on a live site a wrong or missing password changes nothing', async () => {
  const gh = fakeGitHub({ 'index.html': '<h1 data-editable="t">Old</h1>' });
  const change = { action: 'text', page: 'index.html', changes: [{ key: 't', content: 'New' }] };
  assert.deepEqual((await answer(await handle(event({ action: 'auth', token: 'guess' }), env, gh.fetchImpl))).json, { ok: false });
  assert.equal((await handle(event({ ...change, token: 'guess' }), env, gh.fetchImpl)).statusCode, 403);
  assert.equal((await handle(event(change), env, gh.fetchImpl)).statusCode, 403);
  assert.equal((await handle(event({ ...change, token: 'short' }), { ...env, EDIT_TOKEN: 'short' }, gh.fetchImpl)).statusCode, 403, 'a short password is refused');
  assert.equal((await handle(event({ ...change, token: '' }), { ...env, EDIT_TOKEN: '' }, gh.fetchImpl)).statusCode, 403);
  assert.equal((await handle({ httpMethod: 'GET' }, env, gh.fetchImpl)).statusCode, 405);
  assert.equal(gh.calls.length, 0, 'GitHub was never called');
  assert.equal(sameToken('a', 'a'), true);
  assert.equal(sameToken('a', 'b'), false);
  assert.equal(sameToken(undefined, 'b'), false);
});

test('status says which settings are present and never what they hold', async () => {
  let r = await handle(event({ action: 'status' }), env);
  assert.deepEqual(JSON.parse(r.body), { ok: true, configured: { editPassword: true, githubToken: true, repository: true }, ready: true });
  assert.doesNotMatch(r.body, /correct-horse|gh-secret|maya/);
  r = await handle(event({ action: 'status' }), { EDIT_TOKEN: 'tooshort' });
  assert.deepEqual(JSON.parse(r.body), { ok: true, configured: { editPassword: false, githubToken: false, repository: false }, ready: false });
  r = await handle(event({ action: 'text', token: env.EDIT_TOKEN, page: 'index.html', changes: [{ key: 't', content: 'x' }] }), { EDIT_TOKEN: env.EDIT_TOKEN });
  assert.equal(r.statusCode, 500);
});

test('when GitHub refuses, the page hears a plain failure and no secrets', async () => {
  const failing = async () => ({ ok: false, status: 401, json: async () => ({}), text: async () => 'Bad credentials gh-secret' });
  const r = await handle(event({ action: 'text', token: env.EDIT_TOKEN, page: 'index.html', changes: [{ key: 't', content: 'x' }] }), env, failing);
  assert.equal(r.statusCode, 502);
  assert.doesNotMatch(r.body, /gh-secret/);
});

// ---------------------------------------------------------------- tag and check

const PLAIN = `<!doctype html>
<html><head><title>Plain</title>
<style>:root { --brand: #336699; --gap: 12px; --soft: rgb(240, 240, 235); }</style>
</head><body>
<nav><ul><li><a href="/">Home</a></li></ul></nav>
<section style="background-image: url('img/top.jpg')">
  <h1>Rest is a skill</h1>
  <p>Learn it in <strong>six weeks</strong>.</p>
  <a class="btn btn-primary" href="/join">Join the course</a>
  <a href="/about">About me</a>
  <img src="img/maya.jpg" alt="Maya">
  <img srcset="a.jpg 1x, b.jpg 2x" src="a.jpg" alt="Sized">
</section>
<div><p>First <br> line</p><p></p><button>Send</button></div>
<ul><li>One</li><li><p>Two</p></li></ul>
<h2 data-editable="kept">Already tagged</h2>
<script>var x = "<p>not a paragraph</p>";</script>
</body></html>`;

test('tag marks headings, paragraphs, buttons, pictures and colors', () => {
  const plan = planTags(PLAIN, path.join(scratch, 'nowhere', 'index.html'));
  assert.deepEqual(plan.text.map((t) => `${t.key}:${t.tag}`), ['li-1:li', 'h1-1:h1', 'p-1:p', 'button-1:a', 'p-2:p', 'button-2:button', 'li-2:li', 'p-3:p']);
  assert.deepEqual(plan.media.map((m) => `${m.key}:${m.kind}`), ['background-1:background', 'image-1:image']);
  assert.match(plan.html, /<h1 data-editable="h1-1">Rest is a skill<\/h1>/);
  assert.match(plan.html, /<a data-editable="button-1" class="btn btn-primary" href="\/join">/);
  assert.match(plan.html, /<a href="\/about">About me<\/a>/, 'a plain link is left alone');
  assert.match(plan.html, /<img data-editable-media="image-1" src="img\/maya\.jpg"/);
  assert.match(plan.html, /<section data-editable-media="background-1" style=/);
  assert.match(plan.html, /<img srcset=/, 'a picture with several sizes is left alone');
  assert.equal(plan.skipped.length, 1);
  assert.match(plan.html, /<li><p data-editable="p-3">Two<\/p><\/li>/, 'the paragraph is tagged, its list item is the container');
  assert.match(plan.html, /<p><\/p>/, 'an empty paragraph is left alone');
  assert.match(plan.html, /var x = "<p>not a paragraph<\/p>";/, 'script text is left alone');
  assert.match(plan.html, /<meta name="editor-colors" content="--brand, --soft">\n<meta name="editor-stylesheet" content="index\.html">\n<\/head>/);
  assert.doesNotMatch(plan.html, /editor\.js/, 'the script line is the install step');
  assert.equal(plan.html.match(/data-editable="kept"/g).length, 1);
});

test('tag writes the file once and a second run adds nothing', () => {
  const dir = emptyDir();
  fs.mkdirSync(path.join(dir, 'css'));
  fs.mkdirSync(path.join(dir, 'about'));
  fs.writeFileSync(path.join(dir, 'css', 'site.css'), ':root { --accent: #c2643d; }');
  const page = '<html><head><link rel="stylesheet" href="/css/site.css"></head><body><h1>Hello</h1><img src="a.jpg"></body></html>';
  fs.writeFileSync(path.join(dir, 'index.html'), page);
  fs.writeFileSync(path.join(dir, 'about', 'index.html'), page.replace('/css/site.css', '../css/site.css'));
  assert.deepEqual(pages(dir).map((p) => path.relative(dir, p).split(path.sep).join('/')), ['about/index.html', 'index.html']);

  const dry = tagFile(path.join(dir, 'index.html'), dir, { dryRun: true });
  assert.equal(dry.changed, true);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), page, 'a dry run writes nothing');

  for (const p of pages(dir)) tagFile(p, dir);
  for (const p of pages(dir)) {
    const html = fs.readFileSync(p, 'utf8');
    assert.match(html, /<meta name="editor-stylesheet" content="css\/site\.css">/);
    assert.match(html, /<h1 data-editable="h1-1">Hello<\/h1><img data-editable-media="image-1" src="a\.jpg">/);
    assert.equal(tagFile(p, dir).changed, false);
    assert.deepEqual(checkFile(p, dir).problems, []);
  }
});

test('a tagged page saves through the same address', async () => {
  const dir = emptyDir();
  fs.writeFileSync(path.join(dir, 'index.html'), PLAIN);
  tagFile(path.join(dir, 'index.html'), dir);
  const io = localIo(dir);
  assert.equal((await applyEdit({ action: 'text', page: 'index.html', changes: [{ key: 'p-1', content: 'Learn it in <strong>four weeks</strong>.' }] }, io)).json.ok, true);
  assert.equal((await applyEdit({ action: 'colors', stylesheet: 'index.html', changes: [{ variable: '--brand', value: '#112233' }] }, io)).json.ok, true);
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  assert.match(html, /<p data-editable="p-1">Learn it in <strong>four weeks<\/strong>\.<\/p>/);
  assert.match(html, /--brand: #112233; --gap: 12px;/);
});

test('check reports what is editable on the sample site', () => {
  const r = checkFile(path.join(DEMO, 'index.html'), DEMO);
  assert.equal(r.ok, true);
  assert.deepEqual(r.problems, []);
  assert.equal(r.text.length, 35);
  assert.deepEqual(r.media.map((m) => `${m.key}:${m.kind}:${m.now}`), ['hero-image:image:assets/hero.svg', 'about-photo:image:assets/maya.svg', 'retreat-background:background:assets/retreat.svg']);
  assert.deepEqual(r.colors.map((c) => c.variable), ['--paper', '--ink', '--sage', '--ember']);
  assert.equal(r.script, true);
  assert.deepEqual(r.couldTag, { text: 0, media: 0, colors: 0 });
  assert.equal(r.text.find((t) => t.key === 'hero-headline').text, 'Learn to switch off, one long exhale at a time.');
});

test('check names what would stop a save', () => {
  const dir = emptyDir();
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, `<html><head><meta name="editor-colors" content="--a"><meta name="editor-stylesheet" content="missing.css"></head><body>
<h1 data-editable="title">One</h1><h2 data-editable="title">Two</h2>
<p data-editable="bad name">x</p><p data-editable='single'>y</p>
<div data-editable="outer"><span data-editable="inner">z</span><img data-editable-media="pic" src="a.jpg" srcset="a.jpg 2x"></div>
</body></html>`);
  const r = checkFile(file, dir);
  assert.equal(r.ok, false);
  const all = r.problems.join('\n');
  assert.match(all, /"title" is used 2 times/);
  assert.match(all, /"bad name"/);
  assert.match(all, /"single" must be written with double quotes/);
  assert.match(all, /"inner" sits inside another editable element/);
  assert.match(all, /"pic" has a srcset/);
  assert.match(all, /"pic" sits inside editable words/);
  assert.match(all, /missing\.css, which is not in the site folder/);
  assert.match(r.notes.join('\n'), /does not load editor\.js/);
  assert.deepEqual(parse('<p>a<br>b</p>').map((e) => e.tag), ['p', 'br']);
});

// ---------------------------------------------------------------- the command line

test('the command line: check, tag, install', () => {
  const site = copyOfDemo();
  let r = cli('check', site);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /35 pieces of editable text, 3 editable pictures or videos, 4 editable colors/);
  assert.match(r.stdout, /Nothing to fix\./);
  assert.equal(JSON.parse(cli('check', site, '--json').stdout)[0].file, 'index.html');

  const dir = emptyDir();
  fs.writeFileSync(path.join(dir, 'index.html'), PLAIN);
  r = cli('tag', dir, '--dry-run');
  assert.match(r.stdout, /index\.html: would mark 8 pieces of text, 2 pictures, 2 colors from index\.html\./);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), PLAIN);
  r = cli('tag', dir);
  assert.match(r.stdout, /index\.html: marked 8 pieces of text/);
  assert.match(cli('tag', dir).stdout, /index\.html: nothing to add\./);
  assert.equal(cli('check', dir).status, 0);

  fs.mkdirSync(path.join(dir, '.git'));
  r = cli('install', dir);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'editor.js')), fs.readFileSync(path.join(REPO, 'kit', 'editor.js')));
  assert.ok(fs.existsSync(path.join(dir, 'netlify', 'functions', 'site-editor.mjs')));
  assert.match(r.stdout, /added the editor\.js line to index\.html/);
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /<script src="\/editor\.js" defer><\/script>\n<\/body>/);
  r = cli('install', dir);
  assert.match(r.stdout, /already there/);
  assert.doesNotMatch(r.stdout, /added the editor/);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8').match(/editor\.js/g).length, 1);
  fs.writeFileSync(path.join(dir, 'editor.js'), '// theirs');
  r = cli('install', dir);
  assert.equal(r.status, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'editor.js'), 'utf8'), '// theirs', 'a different file is kept');
  assert.equal(cli('install', dir, '--force').status, 0);

  const repo = emptyDir();
  fs.mkdirSync(path.join(repo, '.git'));
  fs.mkdirSync(path.join(repo, 'public'));
  r = cli('install', path.join(repo, 'public'));
  assert.ok(fs.existsSync(path.join(repo, 'netlify', 'functions', 'site-editor.mjs')));
  assert.ok(fs.existsSync(path.join(repo, 'public', 'editor.js')));
  assert.match(r.stdout, /SITE_DIR with the value public/);

  assert.equal(cli('nonsense').status, 1);
  assert.match(cli('help').stdout, /serve \[folder\]/);
  assert.equal(cli('check', path.join(scratch, 'no-such-folder')).status, 1);
});

test('the shipped files hold no dashes, no private paths and only ASCII in pages', () => {
  const files = ['README.md', 'AGENTS.md', 'kit/editor.js', 'kit/netlify/functions/site-editor.mjs', 'demo/site/index.html', 'demo/site/styles.css', 'bin/editor.mjs', 'src/server.mjs', 'src/tag.mjs'];
  for (const f of files) {
    const text = fs.readFileSync(path.join(REPO, f), 'utf8');
    assert.doesNotMatch(text, new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`), `${f} holds an en or em dash`);
    assert.doesNotMatch(text, /\/Users\//, `${f} holds a private path`);
    if (f.endsWith('.html')) assert.doesNotMatch(text, /[^\x00-\x7F]/, `${f} holds a character outside ASCII`);
  }
});
