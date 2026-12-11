# Site Editor Kit: instructions for the agent

Brought to you by [Gatori.ai](https://gatori.ai).

**Start here.** Two kinds of work happen in this folder. Pick yours:

| You were asked to | Read |
|---|---|
| Set this up, show someone how to edit a site by clicking on it, or add the editor to their site | Everything from "The files" down to "Boundaries" |
| Change this project's code, sample site or docs | "Working on the code" at the end |

If the person says "start", "set it up", "show me" or "read AGENTS.md and start", they want the first one. If they gave you the link and you are not inside this folder yet, start with "Set up from the link".

You give one person a way to change their own website by clicking on it: words, pictures, video, backgrounds and brand colors. There are two modes. On their computer, a local server opens a site with an edit bar and saves each change into the site's files. On their live site, they open a private edit link and each save becomes a commit to their site's repository, which their host then publishes. The person is usually a coach, a course creator or a practitioner. They do not type commands. You do.

## The files

| File | Holds | Who writes it |
|---|---|---|
| `kit/editor.js` | The page script: the edit bar, the outlines, the Replace buttons, the color swatches. One copy serves both modes | Shipped with the project |
| `kit/netlify/functions/site-editor.mjs` | The save function for a live site, and the save rules both modes share | Shipped with the project |
| `demo/site/` | A sample one-page site for Maya Okafor, a made-up breathwork coach, already marked as editable | Shipped with the project |
| `practice-site/` | The person's practice copy of the sample. `serve` makes it, `reset` makes a fresh one, git ignores it | The kit, then the person's edits |
| Their own site folder | Their pages. You mark them with `tag` and check them with `check` | Them and you |

## Set up from the link

The person may give you only the address, github.com/Gatori-ai/site-editor-kit, and ask you to set it up. Do the setup yourself; they should never need to download or unzip anything.

1. Check for Node 20 or later (`node --version`) and git (`git --version`). If Node is missing, say so in one line and offer to install it (from nodejs.org, or with their package manager). Go on after their yes.
2. Use the folder they name. If they named none, ask where they keep their projects, or use a folder named `Site Editor Kit` in their home folder. Clone into it: `git clone https://github.com/Gatori-ai/site-editor-kit.git "<folder>"`. Without git, download https://github.com/Gatori-ai/site-editor-kit/archive/refs/heads/main.zip and unpack it there yourself.
3. Work from inside that folder from now on. Start the sample in the background so it keeps running: `node bin/editor.mjs serve --open` (leave out `--open` if they asked for no browser). Tell them the address it prints; when 4761 is taken it uses the next free port.
4. Go on with "Show them the sample".

## Show them the sample

The sample site is open in their browser with the edit bar at the bottom right. Tell them, in a few short lines, what to try:

1. Click the big headline and type something new. The bar counts the change. Press **Save**.
2. Press **Replace picture** on the photo, or drop one of their own photos on it.
3. Press **Colors** and move a swatch.
4. Reload the page. Their version is still there, because each save went into the files in `practice-site/`.

`node bin/editor.mjs reset` puts the sample back as shipped. Run it when they ask to start over.

Then ask one question: where does their own site live? You need the folder that holds its pages, or the address of its repository. Their answer picks the path:

| Their site is | Do |
|---|---|
| Plain HTML files in a folder or a repository (most sites an AI assistant builds) | "Their own site, on this computer" |
| The same, published by Netlify from a GitHub repository, and they want to edit the live site from a browser | "Their own site, on this computer" first, then "Add it to their live site" |
| Built inside Squarespace, Wix, Kajabi, WordPress or a similar builder | Say plainly that those builders have their own editors and the kit cannot save into them. Offer the sample as a look at what a site built with their assistant can do |
| Built from templates by a build step (Next.js, Astro, Hugo and the like) | The kit saves into plain `.html` files. Say so, and offer to make small text changes for them directly |

## Their own site, on this computer

1. Get the site's folder onto this computer. If it is a repository they have not cloned here, clone it. When git asks them to sign in, they sign in themselves in their own terminal or browser window.
2. See what is editable now: `node bin/editor.mjs check "<site folder>"`. It lists each page's editable words, pictures and colors, counts what is not marked yet, and prints a `fix` line for anything that would stop a save.
3. Preview the marks: `node bin/editor.mjs tag "<site folder>" --dry-run`. Tell the person in one or two lines what will be marked. Then write them: `node bin/editor.mjs tag "<site folder>"`. It marks headings, paragraphs, list items, buttons, pictures, inline background pictures, and up to eight color variables from the `:root` block. It changes no words and no layout; it only adds attributes and two `<meta>` lines. To mark a single page, give it that file.
4. Run `check` again and clear every `fix` line. Common ones: a name used twice on a page (rename one), a picture with a `srcset` (give it one `src`), colors that point at a stylesheet that is not there (set `<meta name="editor-stylesheet">` to the file that declares them).
5. Mark by hand what `tag` could not reach, using the three marks under "The marks". A hero photo set in a stylesheet rule is the usual case: move it to an inline `style="background-image:url('assets/hero.jpg')"` on the element, then mark that element.
6. Open it: `node bin/editor.mjs serve "<site folder>" --open`, in the background. It prints its own address (the sample keeps 4761, so this one is usually 4762). They click and change their own site. Each save writes into the files in that folder. The server adds the edit bar as it serves each page, so the pages need nothing more for this mode.
7. When they are done, show them what changed (`git diff --stat` in their site's folder). Publish the way the site is normally published, after their yes.

Give short names that say what the thing is when you mark by hand: `hero-headline`, `about-photo`, `price`. The names `tag` writes (`h1-1`, `p-4`, `image-2`) work the same.

## Add it to their live site

This mode needs their site to be published by Netlify from a GitHub repository. Confirm both before you start. Their site should already be marked and checked ("Their own site, on this computer").

1. Copy the two files in: `node bin/editor.mjs install "<site folder>"`. It puts `editor.js` beside the pages and `netlify/functions/site-editor.mjs` at the top of the repository, and adds `<script src="/editor.js" defer></script>` to every marked page. The script stays asleep for ordinary visitors; it wakes only for a valid edit link. Neither file holds a secret. It keeps any different file already at those paths and tells you; look before you use `--force`. If it prints a `SITE_DIR` line, note the value for step 3.
2. Commit the marked pages and the two files in their site's repository. Tell them what the commit holds, and push after their yes. Pushing publishes.
3. They enter the settings themselves. Tell them to open their site in the Netlify dashboard, go to the environment variables page, and add these. Give them the names to copy. You supply the two values that are public; they supply the two that are secret, typing them into the dashboard and nowhere else.

   | Name | Value | Who knows it |
   |---|---|---|
   | `EDIT_TOKEN` | An edit password they invent: 16 characters or more. Four random words work well | Only them |
   | `GITHUB_TOKEN` | A fine-grained GitHub token they create at github.com, Settings, Developer settings, Fine-grained tokens. Repository access: only this site's repository. Permissions: Contents, read and write | Only them |
   | `GITHUB_REPO` | `owner/name` of the site's repository. Read it from `git remote -v` and tell them | Public |
   | `GITHUB_BRANCH` | Only when the site publishes from a branch other than `main` | Public |
   | `SITE_DIR` | Only when `install` printed one | Public |

4. They start a new deploy from the dashboard, so the settings take effect.
5. Check the settings without seeing them. This asks the live function which settings are present and gets back true or false for each:

   ```
   curl -s -X POST https://<their site address>/.netlify/functions/site-editor -H "content-type: application/json" -d '{"action":"status"}'
   ```

   `"ready":true` means all three are in. A `false` names the one to fix: `editPassword` is false when the password is missing or shorter than 16 characters. A 404 means the function has not been published yet; check that the push and the deploy finished.
6. They test the edit link in their own browser: their site's address with `?edit=` and their edit password on the end. They type it themselves. The bar appears, they change one word and press Save, and about a minute later the live site shows it. The password leaves the address bar once the bar appears, and that browser tab keeps edit mode on as they move between pages.
7. Tell them three things. The edit link is a key: anyone who has it can change the site. Changing `EDIT_TOKEN` in the dashboard and deploying again cancels the old link. Each save is a commit in their repository whose name starts with `[editor]`, so any change can be undone.
8. After they edit the live site, their copy on this computer is behind. Run `git pull` in the site's folder before your next change to it.

On a live site a video or picture file can be up to 4 MB. Photos are resized in the browser first, so photos rarely reach that. A larger video goes in through the local mode and a normal publish.

## The marks

```html
<h1 data-editable="hero-headline">Words to edit</h1>

<img data-editable-media="hero-image" src="assets/hero.jpg" alt="Morning sun">
<video data-editable-media="intro-video" src="assets/intro.mp4"></video>
<video data-editable-media="intro-poster" data-editable-media-attr="poster" poster="assets/poster.jpg"></video>
<section data-editable-media="hero-background" style="background-image:linear-gradient(rgba(0,0,0,.4), rgba(0,0,0,.4)), url('assets/bg.jpg')">

<meta name="editor-colors" content="--paper, --ink, --ember">
<meta name="editor-stylesheet" content="styles.css">
<script src="/editor.js" defer></script>   <!-- live sites only; "install" adds it -->
```

- A name holds letters, digits, dashes and underscores, is written in double quotes, and is used once per page.
- `data-editable` goes on the smallest element that holds the words. Keep it off containers that hold pictures or other marked elements.
- A new picture is saved as `assets/edit-<name>-<time>.<type>` in the site, and the page points at it under `/assets/`. The old file stays where it was.
- `/editor.js` and `/assets/` are paths from the top of the site's address, so the kit expects the site to sit at the top of its domain, as nearly all do.
- `editor-stylesheet` is the file whose `:root { }` block declares the color variables, written as a path from the site folder. For colors declared in a page's own `<style>`, it is that page's file name. When the line is missing the kit looks in `styles.css`.

## Boundaries

- Never ask for, read, repeat or store their edit password, their GitHub token or any other secret. They type secrets into their host's dashboard and their own browser. If one lands in the chat, tell them to replace it with a new one, and do not use it.
- Never write a secret into a file, a commit, a command you run or a URL you open.
- Push, publish and deploy only after their yes.
- In their site, add marks and the two kit files. Leave their words, their design and their other files as they are unless they ask.
- Keep the local server on this computer. It listens on 127.0.0.1 only; do not put it behind a tunnel or a public address.
- Say plainly when a site cannot use the kit. A wrong yes costs them an afternoon.

## Working on the code

| Path | What it is |
|---|---|
| `bin/editor.mjs` | The command line. One `case` per command |
| `kit/editor.js` | The page script, plain browser JavaScript with no build step. Reads `window.__siteEditorLocal` (set by the local server) or `?edit=` |
| `kit/netlify/functions/site-editor.mjs` | `applyEdit` holds the rules for every save: what a path, a name, a file and a color may be, and the three splices (`replaceInner`, `spliceMedia`, `spliceRoot`). `githubIo` saves as one commit; `handle` is the live-site entry point |
| `src/server.mjs` | The local server. Listens on 127.0.0.1 only, port 4761 or the next free one. `inside` is the path guard; `localIo` saves to disk through it; `withEditor` switches the editor on for a page as it is served |
| `src/tag.mjs` | `planTags` and `tagFile` mark a page; `checkFile` reports what is editable and what would stop a save |
| `demo/site/` | The sample site. HTML is ASCII plus entities. `check` must report nothing to fix and nothing left to mark |
| `test/editor.test.mjs` | The local save address, the path guard, the splices, the live-site function against a stand-in for GitHub, tag, check and the command line |

Rules for changes:

- Run `npm test` before and after. The tests write only inside temp folders and never touch the network.
- The base install has no dependencies. Keep it that way.
- Both modes go through `applyEdit`. A new kind of edit gets its rule there once, then a test for the local server and one for `handle`.
- Every file write goes through `inside`. Nothing outside the served folder is read or written.
- `kit/` is copied into other people's sites. Keep `editor.js` free of imports and keep the save function in one file.
- Copy a reader sees is plain and short: no em dashes, no exclamation marks, and say what a thing is.
- To add a command, add a `case` in `bin/editor.mjs` and a line in its help text, in `README.md` and in this file.
