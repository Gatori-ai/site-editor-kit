<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/banner-night.png">
    <img src="assets/banner.png" alt="Site Editor Kit. Click your website and change it. Brought to you by Gatori.ai" width="100%">
  </picture>
</p>

Site Editor Kit lets you click any words or pictures on your own website and change them. Click a headline and type. Drop a new photo on an old one. Pick a new brand color from a swatch. Press Save, and the change is written into your site.

It is for the small fixes: a date, a price, a typo, a new headshot. Your AI assistant built the site; a one-word change should take you ten seconds and no chat at all.

<p align="center"><img src="assets/demo.png" alt="The sample site for Maya Okafor, a made-up breathwork coach, in edit mode: every editable piece of text has a dashed outline, the pictures carry a Replace button, and a small bar at the bottom right holds Colors, Undo and Save." width="100%"></p>

| If you are | Start with |
|---|---|
| A person who wants to edit a site by clicking on it | [Quick start](#quick-start) |
| An AI agent asked to set this up for someone | [AGENTS.md](AGENTS.md) |
| An AI agent asked to change this project | [AGENTS.md, "Working on the code"](AGENTS.md#working-on-the-code) |

## Quick start

**Give your assistant the link.** Open Claude Code, Codex, Cursor or any AI assistant that can run commands, and say:

> Set up github.com/Gatori-ai/site-editor-kit for me and show me how to edit my site by clicking on it.

Your assistant puts the folder on your computer and opens a sample site in your browser with the edit bar on. The sample belongs to Maya Okafor, a made-up breathwork coach. Click her headline and change it. Drop one of your own photos on hers. Open Colors and move a swatch. Every save is written to the sample's files on your computer, so a reload shows your version. Nothing to download or unzip, and no account to make.

Then ask for the same thing on your own site.

## Two ways to use it

**On your computer.** Your assistant points the kit at the folder that holds your site and opens it with the edit bar on. You click and change things; each save goes straight into your site's files. When you are happy, your assistant publishes the site the way it always does. This works for any site made of plain HTML files, wherever it is hosted.

**On your live site.** Your assistant adds two small files to your site. From then on you open your site with a private edit link, change what you like in the browser, and press Save. The change is saved to your site's own GitHub repository as one commit, and your host publishes the site again in about a minute. Today this mode works with sites that Netlify publishes from a GitHub repository.

Sites built inside Squarespace, Wix, Kajabi, WordPress and similar builders already have their own editors, and the kit leaves those alone.

## What you can change

- **Words.** Headlines, paragraphs, buttons, list items, captions. Click, type, Save. Several changes save together.
- **Pictures, video and backgrounds.** Press Replace, or drop a file on the old one. Photos are resized for the web before they are saved. A color tint laid over a background photo stays in place.
- **Colors.** The Colors button shows your site's main colors as swatches. Move one and the whole site follows.

Layout, new sections and fonts stay a job for your assistant.

## Your passwords stay with you

The live-site mode needs three settings: an edit password you invent, a GitHub token for your site's repository, and the repository's name. You type them into your host's dashboard yourself. Your assistant tells you where each one goes and what to click. It never asks you to paste a password or a key into the chat, and you should refuse any assistant that does.

Your edit link holds the edit password. Anyone who has the link can change your site, so share it the way you would share a key. To cancel a link, change the password in your host's dashboard.

Every save on a live site is a commit in your repository whose name starts with `[editor]`, so your site's history shows each change and your assistant can undo any of them.

## Commands

Your assistant runs these for you.

```
node bin/editor.mjs serve --open           the sample site with the edit bar on
node bin/editor.mjs serve <site folder>    your own site with the edit bar on; saves go to its files
node bin/editor.mjs check <site folder>    what is editable on each page, and what would stop a save
node bin/editor.mjs tag <site folder>      mark headings, paragraphs, buttons, pictures and colors as editable
node bin/editor.mjs install <site folder>  add the two files a live site needs, and load the editor on its pages
node bin/editor.mjs reset                  put the practice copy of the sample site back as shipped
```

## How a page is marked

Three small marks in a page's HTML say what can be edited. `tag` adds them for you; they are also easy to write by hand.

```html
<h1 data-editable="hero-headline">Learn to switch off, one long exhale at a time.</h1>

<img data-editable-media="hero-image" src="assets/hero.jpg" alt="Morning sun over calm water">

<meta name="editor-colors" content="--paper, --ink, --ember">
<meta name="editor-stylesheet" content="styles.css">
```

Each name is used once per page. The color names are the CSS variables in your stylesheet's `:root` block.

## What is in the folder

```
AGENTS.md        how an AI agent sets this up and adds it to a site
kit/             the two files that go into a site: editor.js and the save function
demo/site/       the sample site for Maya Okafor, a made-up breathwork coach
practice-site/   your practice copy of the sample (git ignores this folder)
bin/, src/       the command line, the local server, the tag and check helpers
test/            npm test
```

The local server listens on your computer only and writes only inside the site folder you gave it. Nothing is sent anywhere.

## Part of a larger system

Site Editor Kit is one of the free tools from Gatori, each one a part of a business run with an AI assistant. [Embed Anywhere](https://github.com/Gatori-ai/embed-anywhere) puts a page your assistant built onto any site builder. [Idea Tester](https://github.com/Gatori-ai/idea-tester) puts an idea through five hard questions before it costs you a week. More at [gatori.ai](https://gatori.ai).

MIT license.
