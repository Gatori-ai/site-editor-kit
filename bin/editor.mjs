#!/usr/bin/env node
// Site Editor Kit: the command line. One case per command.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { KIT, PORT, PRACTICE, listen, running, practiceSite } from '../src/server.mjs';
import { checkFile, tagFile, addScript, pages } from '../src/tag.mjs';

const HELP = `Site Editor Kit

  node bin/editor.mjs serve [folder] [--open] [--port 4761]   open a site with the edit bar on; saves go to its files
  node bin/editor.mjs check <folder or page> [--json]          what is editable on each page, and what would stop a save
  node bin/editor.mjs tag <folder or page> [--dry-run]         mark headings, paragraphs, buttons, pictures and colors as editable
  node bin/editor.mjs install <site folder> [--functions <folder>] [--force]
                                                               copy editor.js and the save function into a site, and load editor.js on its marked pages
  node bin/editor.mjs reset                                    put the practice copy of the sample site back as shipped

serve with no folder opens a practice copy of the sample site (practice-site/, which git ignores).
The server listens on this computer only.`;

function flags(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('--')) {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--') || ['open', 'json', 'dry-run', 'force'].includes(a.slice(2))) out[a.slice(2)] = true;
      else out[a.slice(2)] = args[++i];
    } else out._.push(a);
  }
  return out;
}

function openUrl(url) {
  const cmd = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).unref(); } catch { /* the address is printed */ }
}

function need(target, what) {
  if (!target) throw new Error(`Name ${what}. Run "node bin/editor.mjs help" for the commands.`);
  const full = path.resolve(target);
  if (!fs.existsSync(full)) throw new Error(`${target} was not found.`);
  return full;
}

const rootOf = (target) => (fs.statSync(target).isDirectory() ? target : path.dirname(target));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

const [cmd, ...rest] = process.argv.slice(2);
const f = flags(rest);

try {
  switch (cmd) {
    case 'serve': {
      const root = f._[0] ? need(f._[0], 'the site folder') : practiceSite();
      if (!fs.statSync(root).isDirectory()) throw new Error('serve takes a folder. Give it the folder that holds index.html.');
      let port = Number(f.port) || PORT;
      let state = await running(root, port);
      for (let i = 0; state === 'other' && i < 20; i++) state = await running(root, ++port);
      const url = `http://localhost:${port}/`;
      if (state === 'same') { console.log(`Site Editor Kit is already running at ${url}`); if (f.open) openUrl(url); break; }
      await listen(root, port);
      console.log(`Site Editor Kit is running at ${url}\nSite folder: ${root}\nEvery save writes to the files in that folder.\nThe page works while this process runs. Press Ctrl+C to stop it.`);
      if (f.open) openUrl(url);
      break;
    }
    case 'check': {
      const target = need(f._[0], 'a site folder or a page');
      const root = rootOf(target);
      const reports = pages(target).map((p) => checkFile(p, root));
      if (f.json) {
        console.log(JSON.stringify(reports.map((r) => ({ ...r, file: path.relative(root, r.file) || path.basename(r.file) })), null, 2));
      } else {
        if (!reports.length) console.log('  No .html pages in that folder.');
        for (const r of reports) {
          console.log(`\n${path.relative(root, r.file) || path.basename(r.file)}`);
          console.log(`  ${plural(r.text.length, 'piece')} of editable text, ${r.media.length} editable ${r.media.length === 1 ? 'picture or video' : 'pictures or videos'}, ${plural(r.colors.length, 'editable color')}`);
          for (const t of r.text) console.log(`    words      ${t.key.padEnd(20)} <${t.tag}> ${t.text}`);
          for (const m of r.media) console.log(`    ${m.kind.padEnd(10)} ${m.key.padEnd(20)} ${m.now}`);
          for (const c of r.colors) console.log(`    color      ${c.variable.padEnd(20)} ${c.value || 'not declared yet'}${r.stylesheet ? `  (${r.stylesheet})` : ''}`);
          const more = r.couldTag.text + r.couldTag.media + r.couldTag.colors;
          if (more) console.log(`  not editable yet: ${plural(r.couldTag.text, 'piece')} of text, ${plural(r.couldTag.media, 'picture')}, ${plural(r.couldTag.colors, 'color')}. "tag" marks them.`);
          for (const s of r.skipped) console.log(`  read  ${s}`);
          for (const n of r.notes) console.log(`  read  ${n}`);
          for (const p of r.problems) console.log(`  fix   ${p}`);
        }
        const bad = reports.reduce((n, r) => n + r.problems.length, 0);
        console.log(bad ? `\n  ${bad} to fix.` : '\n  Nothing to fix.');
      }
      process.exitCode = reports.every((r) => r.ok) ? 0 : 1;
      break;
    }
    case 'tag': {
      const target = need(f._[0], 'a site folder or a page');
      const root = rootOf(target);
      const dryRun = !!f['dry-run'];
      const list = pages(target);
      if (!list.length) console.log('  No .html pages in that folder.');
      for (const p of list) {
        const plan = tagFile(p, root, { dryRun });
        const name = path.relative(root, p) || path.basename(p);
        if (!plan.changed) { console.log(`${name}: nothing to add.`); continue; }
        console.log(`${name}: ${dryRun ? 'would mark' : 'marked'} ${plural(plan.text.length, 'piece')} of text, ${plural(plan.media.length, 'picture')}${plan.colors ? `, ${plural(plan.colors.variables.length, 'color')} from ${plan.colors.stylesheet}` : ''}.`);
        for (const s of plan.skipped) console.log(`  read  ${s}`);
      }
      console.log(dryRun ? 'Nothing was written. Run it again without --dry-run to write the tags.' : `Run "node bin/editor.mjs check ${f._[0]}" to see every editable piece.`);
      break;
    }
    case 'install': {
      const site = need(f._[0], 'the site folder (the one that holds index.html)');
      if (!fs.statSync(site).isDirectory()) throw new Error('install takes the site folder.');
      // The save function sits at the top of the repository; the page script sits with the pages.
      let top = site;
      for (let dir = site; ; dir = path.dirname(dir)) {
        if (fs.existsSync(path.join(dir, '.git'))) { top = dir; break; }
        if (path.dirname(dir) === dir) break;
      }
      const functions = typeof f.functions === 'string' ? path.resolve(f.functions) : path.join(top, 'netlify', 'functions');
      const copies = [
        [path.join(KIT, 'editor.js'), path.join(site, 'editor.js')],
        [path.join(KIT, 'netlify', 'functions', 'site-editor.mjs'), path.join(functions, 'site-editor.mjs')]
      ];
      let blocked = false;
      for (const [from, to] of copies) {
        const same = fs.existsSync(to) && fs.readFileSync(to).equals(fs.readFileSync(from));
        if (same) { console.log(`  already there   ${to}`); continue; }
        if (fs.existsSync(to) && !f.force) { console.log(`  kept as it is   ${to} (a different file has this name; add --force to replace it)`); blocked = true; continue; }
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(from, to);
        console.log(`  copied          ${to}`);
      }
      for (const p of pages(site)) if (addScript(p)) console.log(`  added the editor.js line to ${path.relative(site, p)}`);
      const dir = path.relative(top, site).split(path.sep).join('/');
      if (dir) console.log(`\nThe pages sit in "${dir}" inside the repository. Add the site setting SITE_DIR with the value ${dir}.`);
      process.exitCode = blocked ? 1 : 0;
      break;
    }
    case 'reset': {
      practiceSite({ fresh: true });
      console.log(`The practice site is back as shipped: ${PRACTICE}`);
      break;
    }
    case undefined: case 'help': case '--help': case '-h':
      console.log(HELP); break;
    default:
      console.log(`There is no "${cmd}" command.\n\n${HELP}`); process.exitCode = 1;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
