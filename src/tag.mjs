// Tagging and checking pages.
//   planTags / tagFile   mark the words, pictures and colors of an existing page as editable
//   checkFile            report what on a page is editable, and what would stop a save
import fs from 'node:fs';
import path from 'node:path';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const TEXT_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'figcaption', 'button', 'summary', 'dt', 'dd']);
// An element holding any of these is a container, and its parts get tagged one by one.
const BLOCKS = new Set(['div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'section', 'article', 'table', 'form',
  'img', 'video', 'audio', 'iframe', 'input', 'select', 'textarea', 'picture', 'figure', 'blockquote', 'header', 'footer', 'nav', 'main', 'aside', 'button']);
const SKIP_INSIDE = new Set(['head', 'template', 'noscript', 'select', 'form']);
const BUTTON_CLASS = /(^|[\s_-])(btn|button|cta)([\s_-]|$)/i;
const COLOR_VALUE = /^(#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))$/;
const SAFE_KEY = /^[a-zA-Z0-9_-]{1,80}$/;
const TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(script|style|textarea|svg)\b[^>]*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;

export function attr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : (new RegExp(`(?:^|\\s)${name}(?=\\s|/|$)`, 'i').test(attrs) ? '' : null);
}

// A flat list of the page's elements with where each one opens and closes.
export function parse(html) {
  const els = [];
  const stack = [];
  TOKEN.lastIndex = 0;
  let m;
  while ((m = TOKEN.exec(html))) {
    if (!m[3]) continue; // a comment, the doctype, or a script, style, textarea or svg taken whole
    const tag = m[3].toLowerCase();
    if (m[2]) {
      const at = stack.map((e) => e.tag).lastIndexOf(tag);
      if (at === -1) continue;
      const el = stack[at];
      el.closeStart = m.index;
      el.closeEnd = m.index + m[0].length;
      stack.length = at; // anything opened after it and never closed stays without an end
      continue;
    }
    const el = {
      tag, attrs: m[4] || '', openStart: m.index, openEnd: m.index + m[0].length,
      closeStart: null, closeEnd: null, parent: stack[stack.length - 1] || null
    };
    els.push(el);
    if (!VOID.has(tag) && !m[0].endsWith('/>')) stack.push(el);
  }
  return els;
}

const ancestors = (el) => { const out = []; for (let p = el.parent; p; p = p.parent) out.push(p); return out; };
const inner = (html, el) => (el.closeStart === null ? '' : html.slice(el.openEnd, el.closeStart));
const plain = (s) => s.replace(/<(script|style|svg)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();
const isLocal = (href) => href && !/^([a-z]+:)?\/\//i.test(href) && !/^(data|mailto|tel):/i.test(href);

// The first :root block's color variables, with where they were found.
function rootColors(text) {
  const m = /:root\s*{([^}]*)}/.exec(text);
  if (!m) return [];
  const out = [];
  for (const d of m[1].matchAll(/(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+)/g)) {
    if (COLOR_VALUE.test(d[2].trim())) out.push({ variable: d[1], value: d[2].trim() });
  }
  return out;
}

// Where a page's colors are declared: its own <style>, or a stylesheet file it links to.
// Paths are relative to the site folder, with forward slashes.
function colorSources(html, file, root) {
  const rel = (f) => path.relative(root, f).split(path.sep).join('/');
  const sources = [];
  for (const el of parse(html)) {
    if (el.tag !== 'link' || !/stylesheet/i.test(attr(el.attrs, 'rel') || '')) continue;
    const href = (attr(el.attrs, 'href') || '').split(/[?#]/)[0];
    if (!isLocal(href)) continue;
    const sheet = href.startsWith('/') ? path.join(root, href) : path.resolve(path.dirname(file), href);
    if (!sheet.startsWith(root + path.sep) || !fs.existsSync(sheet)) continue;
    sources.push({ stylesheet: rel(sheet), colors: rootColors(fs.readFileSync(sheet, 'utf8')) });
  }
  const own = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((s) => s[1]).join('\n');
  sources.push({ stylesheet: rel(file), colors: rootColors(own) });
  return sources;
}

function metas(els) {
  const out = {};
  for (const el of els) if (el.tag === 'meta' && attr(el.attrs, 'name')) out[attr(el.attrs, 'name').toLowerCase()] = attr(el.attrs, 'content') || '';
  return out;
}

const hasScript = (html) => /<script\b[^>]*\bsrc=["'][^"']*editor\.js["']/i.test(html);

// What tagging would add to one page. Changes nothing.
export function planTags(html, file = 'index.html', root = path.dirname(path.resolve(file))) {
  const els = parse(html);
  const used = new Set();
  for (const el of els) for (const n of ['data-editable', 'data-editable-media']) { const v = attr(el.attrs, n); if (v) used.add(v); }
  const counts = {};
  const key = (base) => { let k; do { counts[base] = (counts[base] || 0) + 1; k = `${base}-${counts[base]}`; } while (used.has(k)); used.add(k); return k; };

  const inserts = [];
  const text = [], media = [], skipped = [];
  const taggedText = new Set(els.filter((e) => attr(e.attrs, 'data-editable') !== null));

  for (const el of els) {
    const up = ancestors(el);
    if (up.some((a) => SKIP_INSIDE.has(a.tag))) continue;

    // Pictures, video and inline backgrounds.
    if (attr(el.attrs, 'data-editable-media') === null) {
      const style = attr(el.attrs, 'style') || '';
      let kind = null;
      if (el.tag === 'img') kind = 'image';
      else if (el.tag === 'video') kind = 'video';
      else if (/background(-image)?\s*:[^;]*url\(/i.test(style)) kind = 'background';
      if (kind === 'image' && (attr(el.attrs, 'srcset') !== null || up.some((a) => a.tag === 'picture'))) {
        skipped.push(`A picture with several sizes (srcset) near "${(attr(el.attrs, 'alt') || attr(el.attrs, 'src') || '').slice(0, 50)}". Give it one src to make it editable.`);
      } else if (kind === 'image' && /^data:/i.test(attr(el.attrs, 'src') || '')) {
        /* a picture written into the page itself stays as it is */
      } else if (kind && !up.some((a) => taggedText.has(a))) {
        const k = key(kind);
        inserts.push({ at: el.openStart + 1 + el.tag.length, text: ` data-editable-media="${k}"` });
        media.push({ key: k, tag: el.tag, kind });
      }
    }

    // Words.
    const isButtonLink = el.tag === 'a' && BUTTON_CLASS.test(attr(el.attrs, 'class') || '');
    if (!TEXT_TAGS.has(el.tag) && !isButtonLink) continue;
    if (el.closeStart === null || attr(el.attrs, 'data-editable') !== null) continue;
    if (up.some((a) => taggedText.has(a))) continue;
    const content = inner(html, el);
    if (!plain(content) || /{{|{%|<\?|<%/.test(content)) continue;
    const kids = els.filter((k) => k.openStart > el.openStart && k.openStart < el.closeStart);
    if (kids.some((k) => BLOCKS.has(k.tag) || attr(k.attrs, 'data-editable') !== null || attr(k.attrs, 'data-editable-media') !== null)) continue;
    const base = el.tag === 'a' ? 'button' : el.tag === 'blockquote' ? 'quote' : el.tag === 'figcaption' ? 'caption' : el.tag;
    const k = key(base);
    taggedText.add(el);
    inserts.push({ at: el.openStart + 1 + el.tag.length, text: ` data-editable="${k}"` });
    text.push({ key: k, tag: el.tag, text: plain(content).slice(0, 70) });
  }

  // Colors: name the variables once in the head, and say which file declares them.
  const meta = metas(els);
  let colors = null;
  const headEnd = /<\/head>/i.exec(html);
  if (!meta['editor-colors'] && headEnd) {
    const source = colorSources(html, path.resolve(file), path.resolve(root)).find((s) => s.colors.length);
    if (source) {
      const names = source.colors.slice(0, 8).map((c) => c.variable);
      colors = { stylesheet: source.stylesheet, variables: names };
      inserts.push({ at: headEnd.index, text: `<meta name="editor-colors" content="${names.join(', ')}">\n<meta name="editor-stylesheet" content="${source.stylesheet}">\n` });
    }
  }

  let out = html;
  for (const ins of inserts.sort((a, b) => b.at - a.at)) out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
  return { html: out, text, media, colors, skipped, changed: out !== html };
}

// Adds the line that loads editor.js to a marked page. A live site needs it; the local server adds it by itself.
export function addScript(file) {
  const html = fs.readFileSync(file, 'utf8');
  const marked = /\sdata-editable(-media)?=|<meta\s+name=["']editor-colors["']/i.test(html);
  const at = html.toLowerCase().lastIndexOf('</body>');
  if (!marked || hasScript(html) || at === -1) return false;
  fs.writeFileSync(file, `${html.slice(0, at)}<script src="/editor.js" defer></script>\n${html.slice(at)}`);
  return true;
}

export function tagFile(file, root, { dryRun = false } = {}) {
  const html = fs.readFileSync(file, 'utf8');
  const plan = planTags(html, file, root);
  if (plan.changed && !dryRun) fs.writeFileSync(file, plan.html);
  return plan;
}

// What on one page is editable today, and what would stop a save.
export function checkFile(file, root = path.dirname(path.resolve(file))) {
  const html = fs.readFileSync(file, 'utf8');
  const els = parse(html);
  const problems = [];
  const notes = [];
  const text = [], media = [], colors = [];
  const seen = new Map();
  const count = (k, what) => { seen.set(`${what}:${k}`, (seen.get(`${what}:${k}`) || 0) + 1); };

  for (const el of els) {
    const t = attr(el.attrs, 'data-editable');
    if (t !== null) {
      count(t, 'text');
      if (!SAFE_KEY.test(t)) problems.push(`data-editable="${t}" on <${el.tag}>: a name uses letters, digits, dashes and underscores only.`);
      else if (!new RegExp(`\\sdata-editable="${t}"`).test(html.slice(el.openStart, el.openEnd))) problems.push(`data-editable for "${t}" must be written with double quotes.`);
      if (el.closeStart === null) problems.push(`<${el.tag} data-editable="${t}"> has no closing tag, so its words cannot be saved.`);
      if (ancestors(el).some((a) => attr(a.attrs, 'data-editable') !== null)) problems.push(`"${t}" sits inside another editable element. Tag one or the other.`);
      text.push({ key: t, tag: el.tag, text: plain(inner(html, el)).slice(0, 70) });
    }
    const m = attr(el.attrs, 'data-editable-media');
    if (m !== null) {
      count(m, 'media');
      if (!SAFE_KEY.test(m)) problems.push(`data-editable-media="${m}" on <${el.tag}>: a name uses letters, digits, dashes and underscores only.`);
      else if (!new RegExp(`\\sdata-editable-media="${m}"`).test(html.slice(el.openStart, el.openEnd))) problems.push(`data-editable-media for "${m}" must be written with double quotes.`);
      const kind = el.tag === 'img' ? 'image' : el.tag === 'video' ? 'video' : 'background';
      if (kind === 'image' && attr(el.attrs, 'srcset') !== null) problems.push(`"${m}" has a srcset, which would keep showing the old picture. Remove the srcset.`);
      if (ancestors(el).some((a) => attr(a.attrs, 'data-editable') !== null)) problems.push(`"${m}" sits inside editable words. Saving the words would overwrite the picture's tag. Move the data-editable to the text beside it.`);
      const now = kind === 'background' ? ((/url\(\s*['"]?([^'")]+)/.exec(attr(el.attrs, 'style') || '') || [])[1] || 'set in the stylesheet') : (attr(el.attrs, attr(el.attrs, 'data-editable-media-attr') || 'src') || '');
      media.push({ key: m, tag: el.tag, kind, now });
    }
  }
  for (const [k, n] of seen) if (n > 1) problems.push(`The name "${k.split(':')[1]}" is used ${n} times on this page. Only the first one would be saved. Give each its own name.`);

  const meta = metas(els);
  let stylesheet = null;
  if (meta['editor-colors']) {
    stylesheet = (meta['editor-stylesheet'] || 'styles.css').replace(/^\/+/, '');
    const sheetFile = path.resolve(root, stylesheet);
    const names = meta['editor-colors'].split(',').map((s) => s.trim()).filter(Boolean);
    if (!sheetFile.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(sheetFile)) {
      problems.push(`The colors point at ${stylesheet}, which is not in the site folder. Set <meta name="editor-stylesheet"> to the file that declares them.`);
    } else {
      const source = fs.readFileSync(sheetFile, 'utf8');
      const sheetText = /\.html?$/i.test(stylesheet) ? [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((s) => s[1]).join('\n') : source;
      const declared = rootColors(sheetText);
      if (!/:root\s*{/.test(sheetText)) problems.push(`${stylesheet} has no :root block, so a color has nowhere to be saved.`);
      for (const n of names) {
        const found = declared.find((d) => d.variable === n);
        if (found) colors.push(found);
        else { colors.push({ variable: n, value: null }); notes.push(`${n} is not declared in the :root block of ${stylesheet}. The first save adds it there.`); }
      }
    }
  }

  const script = hasScript(html);
  const editable = text.length + media.length + colors.length;
  if (editable && !script) notes.push('The page does not load editor.js yet. The local server adds it while it serves the page. For a live site, "install" writes the line.');
  const plan = planTags(html, file, root);
  const couldTag = { text: plan.text.length, media: plan.media.length, colors: plan.colors ? plan.colors.variables.length : 0 };
  return { file, ok: problems.length === 0, text, media, colors, stylesheet, script, problems, notes, couldTag, skipped: plan.skipped };
}

// Every page in a folder (or the one file given), skipping hidden folders and node_modules.
export function pages(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.html?$/i.test(e.name)) out.push(full);
    }
  };
  walk(target);
  return out;
}
