// Site Editor Kit: the page script. One copy serves both modes.
//
//   On your own computer   the local server (node bin/editor.mjs serve) switches it on.
//   On a live site         it switches on at ?edit=<your edit password>.
//
// Three kinds of edit:
//   [data-editable]             words: click, type, Save
//   [data-editable-media]       a picture, a video or a background: Replace, or drop a file on it
//   <meta name="editor-colors"> site colors: the Colors button
//
// Every save goes to one address. Locally it writes the files on disk.
// On a live site it commits to the site's repository and the host publishes again.
(function () {
  var ENDPOINT = '/.netlify/functions/site-editor';
  var STORE = 'site-editor-token';
  var INK = '#1b1a17', PEARL = '#f2ece0', RED = '#c23b25', MUTED = '#a59d8f', LINE = '#4a463e';
  var FONT = 'system-ui,-apple-system,"Segoe UI",sans-serif';

  var params = new URLSearchParams(window.location.search);
  var local = window.__siteEditorLocal || '';
  var stored = null;
  try { stored = window.sessionStorage.getItem(STORE); } catch (e) { /* storage is off */ }
  var token = local || params.get('edit') || stored;
  if (!token) return;

  var mode = { local: !!local, maxBytes: 4 * 1024 * 1024 };

  function currentPage() {
    var page = window.location.pathname.replace(/^\/+/, '');
    if (!page || page.charAt(page.length - 1) === '/') return page + 'index.html';
    return /\.html?$/i.test(page) ? page : page + '.html';
  }

  function call(action, payload) {
    var body = { action: action, token: token };
    for (var k in payload || {}) body[k] = payload[k];
    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return { ok: false, error: 'The save address did not answer (' + res.status + ').' }; });
    });
  }

  function start() {
    call('auth').then(function (data) {
      if (!data.ok) {
        try { window.sessionStorage.removeItem(STORE); } catch (e) { /* storage is off */ }
        return;
      }
      mode.local = !!data.local;
      if (data.maxBytes) mode.maxBytes = data.maxBytes;
      if (!local) {
        // Keep the password for this tab and take it out of the address bar.
        try { window.sessionStorage.setItem(STORE, token); } catch (e) { /* storage is off */ }
        if (params.has('edit') && window.history.replaceState) {
          params.delete('edit');
          var q = params.toString();
          window.history.replaceState(null, '', window.location.pathname + (q ? '?' + q : '') + window.location.hash);
        }
      }
      var bar = buildBar();
      var colors = activateColors(bar);
      var text = activateText(bar);
      var media = activateMedia();
      if (!text && !media && !colors) bar.say('Nothing on this page is tagged for editing yet.');
    }).catch(function (e) { console.error('[site editor] could not start:', e); });
  }

  function savedMessage() {
    return mode.local ? 'Saved to your files.' : 'Saved. Your site updates in about a minute.';
  }

  // ------------------------------------------------------------------ the bar

  function button(label, primary) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'font:600 13px/1 ' + FONT + ';padding:9px 14px;border-radius:6px;cursor:pointer;margin:0;' +
      (primary ? 'background:' + RED + ';color:#fffdf9;border:1px solid ' + RED + ';'
        : 'background:transparent;color:' + PEARL + ';border:1px solid ' + LINE + ';');
    return b;
  }

  function buildBar() {
    var root = document.createElement('div');
    root.setAttribute('data-site-editor', 'bar');
    root.style.cssText = 'position:fixed;bottom:22px;right:22px;z-index:2147483000;background:' + INK + ';color:' + PEARL +
      ';font:13px/1.3 ' + FONT + ';border-radius:12px;padding:10px 12px 10px 16px;display:flex;align-items:center;gap:10px;' +
      'box-shadow:0 6px 30px rgba(0,0,0,.35);border:1px solid ' + LINE + ';max-width:calc(100vw - 44px);flex-wrap:wrap;';
    var dot = document.createElement('span');
    dot.style.cssText = 'width:9px;height:9px;border-radius:50%;background:' + RED + ';flex:none;';
    var status = document.createElement('span');
    status.style.cssText = 'color:' + PEARL + ';margin-right:4px;';
    status.textContent = 'Edit mode';
    var slot = document.createElement('span');
    slot.style.cssText = 'display:flex;gap:8px;align-items:center;';
    root.appendChild(dot); root.appendChild(status); root.appendChild(slot);
    document.body.appendChild(root);
    return {
      root: root,
      slot: slot,
      say: function (text, good) { status.textContent = text; dot.style.background = good ? '#5fae6b' : RED; }
    };
  }

  // ------------------------------------------------------------------ words

  function activateText(bar) {
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-editable]'));
    if (!els.length) return false;
    var originals = new Map();

    var undo = button('Undo');
    var save = button('Save', true);
    bar.slot.appendChild(undo); bar.slot.appendChild(save);

    function changed() {
      return els.filter(function (el) { return el.innerHTML.trim() !== originals.get(el).trim(); });
    }
    function refresh() {
      var n = changed().length;
      save.disabled = undo.disabled = n === 0;
      save.style.opacity = undo.style.opacity = n === 0 ? '.45' : '1';
      save.textContent = 'Save';
      if (n) bar.say(n === 1 ? '1 change to save' : n + ' changes to save');
    }

    els.forEach(function (el) {
      originals.set(el, el.innerHTML);
      try { el.contentEditable = 'plaintext-only'; } catch (e) { el.contentEditable = 'true'; }
      if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
      el.spellcheck = true;
      el.style.outline = '2px dashed rgba(194,59,37,.55)';
      el.style.outlineOffset = '3px';
      el.style.borderRadius = '3px';
      el.style.cursor = 'text';
      el.addEventListener('input', refresh);
      el.addEventListener('focus', function () { el.style.outline = '2px solid ' + RED; });
      el.addEventListener('blur', function () { el.style.outline = '2px dashed rgba(194,59,37,.55)'; });
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); el.blur(); }
      });
      el.addEventListener('paste', function (e) {
        if (el.contentEditable === 'plaintext-only') return;
        e.preventDefault();
        var t = (e.clipboardData || window.clipboardData).getData('text');
        document.execCommand('insertText', false, t.replace(/\s*\n\s*/g, ' '));
      });
    });

    // A click on an editable link or button places the cursor. It does not follow the link.
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('[data-editable]') && t.closest('a,button,label,summary')) e.preventDefault();
    }, true);

    window.addEventListener('beforeunload', function (e) {
      if (changed().length) { e.preventDefault(); e.returnValue = ''; }
    });

    undo.addEventListener('click', function () {
      els.forEach(function (el) { el.innerHTML = originals.get(el); });
      refresh();
      bar.say('Changes undone');
    });

    save.addEventListener('click', function () {
      var list = changed();
      if (!list.length) return;
      save.disabled = undo.disabled = true;
      save.textContent = 'Saving';
      bar.say('Saving');
      call('text', {
        page: currentPage(),
        changes: list.map(function (el) { return { key: el.getAttribute('data-editable'), content: el.innerHTML.trim() }; })
      }).then(function (data) {
        if (data.ok) {
          list.forEach(function (el) { originals.set(el, el.innerHTML); });
          refresh();
          bar.say(savedMessage(), true);
        } else {
          save.disabled = undo.disabled = false;
          save.textContent = 'Try again';
          bar.say(data.error || 'The save did not go through.');
        }
      }).catch(function () {
        save.disabled = undo.disabled = false;
        save.textContent = 'Try again';
        bar.say('No connection. Your changes are still on the page.');
      });
    });

    refresh();
    bar.say('Edit mode. Click any outlined words.');
    return true;
  }

  // ------------------------------------------------------------------ pictures, video, backgrounds

  function activateMedia() {
    var els = Array.prototype.slice.call(document.querySelectorAll('[data-editable-media]'));
    if (!els.length) return false;

    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime';
    input.style.display = 'none';
    document.body.appendChild(input);
    var target = null;
    input.addEventListener('change', function () {
      if (target && input.files && input.files[0]) saveMedia(target.el, input.files[0], target.chip);
      input.value = '';
    });

    var items = els.map(function (el) {
      var kind = el.tagName === 'IMG' ? 'picture' : el.tagName === 'VIDEO' ? 'video' : 'background';
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.setAttribute('data-site-editor', 'chip');
      chip.textContent = 'Replace ' + kind;
      chip.style.cssText = 'position:absolute;z-index:2147482000;font:600 12px/1 ' + FONT + ';padding:8px 11px;border-radius:6px;' +
        'background:' + INK + ';color:' + PEARL + ';border:1px solid ' + LINE + ';cursor:pointer;box-shadow:0 2px 12px rgba(0,0,0,.3);margin:0;';
      chip.dataset.label = chip.textContent;
      document.body.appendChild(chip);
      var item = { el: el, chip: chip };
      chip.addEventListener('click', function () { target = item; input.click(); });

      el.style.outline = '2px dashed rgba(194,59,37,.55)';
      el.style.outlineOffset = '-2px';
      el.addEventListener('dragover', function (e) { e.preventDefault(); el.style.outline = '3px solid ' + RED; });
      el.addEventListener('dragleave', function () { el.style.outline = '2px dashed rgba(194,59,37,.55)'; });
      el.addEventListener('drop', function (e) {
        e.preventDefault();
        el.style.outline = '2px dashed rgba(194,59,37,.55)';
        if (e.dataTransfer.files && e.dataTransfer.files[0]) saveMedia(el, e.dataTransfer.files[0], chip);
      });
      return item;
    });

    function place() {
      items.forEach(function (item) {
        var r = item.el.getBoundingClientRect();
        item.chip.style.display = r.width && r.height ? '' : 'none';
        item.chip.style.top = (r.top + window.scrollY + 12) + 'px';
        item.chip.style.left = (r.left + window.scrollX + 12) + 'px';
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('load', place);
    if (window.ResizeObserver) new ResizeObserver(place).observe(document.body);
    return true;
  }

  function chipSay(chip, text, hold) {
    chip.textContent = text;
    if (!hold) setTimeout(function () { chip.textContent = chip.dataset.label; }, 3500);
  }

  function saveMedia(el, file, chip) {
    var isImage = /^image\/(jpeg|png|webp|gif)$/.test(file.type);
    var isVideo = /^video\/(mp4|webm|quicktime)$/.test(file.type);
    if (!isImage && !isVideo) return chipSay(chip, 'Use a JPG, PNG, WebP, GIF, MP4, WebM or MOV file');
    if (isVideo && file.size > mode.maxBytes) {
      return chipSay(chip, 'That video is over ' + Math.floor(mode.maxBytes / 1024 / 1024) + ' MB');
    }

    var key = el.getAttribute('data-editable-media');
    var attr = el.getAttribute('data-editable-media-attr') || (el.tagName === 'IMG' || el.tagName === 'VIDEO' ? 'src' : 'bg');
    // Read the background before it changes. It is often a tint laid over a photo,
    // and the tint has to survive the swap.
    var before = attr === 'bg' ? getComputedStyle(el).backgroundImage : null;
    chipSay(chip, 'Saving', true);

    var ready = isImage ? shrinkImage(file) : Promise.resolve({ blob: file, type: file.type, url: URL.createObjectURL(file) });
    ready.then(function (made) {
      if (made.blob.size > mode.maxBytes) throw new Error('That file is over ' + Math.floor(mode.maxBytes / 1024 / 1024) + ' MB');
      var ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }[made.type];
      var filename = 'edit-' + key + '-' + Date.now() + '.' + ext;
      var finalUrl = '/assets/' + filename;
      var cssValue = null;
      if (attr === 'bg') {
        cssValue = backgroundWith(before, finalUrl);
        el.style.backgroundImage = backgroundWith(before, made.url);
      } else if (attr === 'poster') {
        el.poster = made.url;
      } else {
        el.removeAttribute('srcset');
        el.src = made.url;
      }
      return toBase64(made.blob).then(function (base64) {
        return call('media', {
          page: currentPage(), key: key, attr: attr, filename: filename,
          contentType: made.type, dataBase64: base64, cssValue: cssValue
        });
      });
    }).then(function (data) {
      chipSay(chip, data.ok ? savedMessage() : (data.error || 'The save did not go through.'));
    }).catch(function (e) {
      chipSay(chip, (e && e.message) || 'The save did not go through.');
    });
  }

  // Keeps every layer that is not a file (a gradient tint, say) and swaps the last url() layer.
  function backgroundWith(current, newUrl) {
    var urlValue = "url('" + newUrl + "')";
    if (!current || current === 'none') return urlValue;
    var layers = [], depth = 0, from = 0;
    for (var i = 0; i < current.length; i++) {
      var ch = current.charAt(i);
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) { layers.push(current.slice(from, i)); from = i + 1; }
    }
    layers.push(current.slice(from));
    var last = -1;
    for (var j = layers.length - 1; j >= 0; j--) {
      if (/^\s*url\(/i.test(layers[j])) { last = j; break; }
    }
    if (last === -1) layers.push(urlValue); else layers[last] = urlValue;
    return layers.join(', ').split(window.location.origin).join('').replace(/"/g, "'").replace(/\s+/g, ' ').trim();
  }

  // Pictures go up at 1600 pixels on the long side, which is plenty for a web page.
  function shrinkImage(file) {
    if (file.type === 'image/gif') return Promise.resolve({ blob: file, type: file.type, url: URL.createObjectURL(file) });
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        var canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        var ctx = canvas.getContext('2d');
        var type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (blob) {
          URL.revokeObjectURL(url);
          if (!blob) return reject(new Error('That picture could not be read'));
          resolve({ blob: blob, type: type, url: URL.createObjectURL(blob) });
        }, type, 0.84);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('That picture could not be read')); };
      img.src = url;
    });
  }

  function toBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result).split(',')[1] || ''); };
      reader.onerror = function () { reject(new Error('That file could not be read')); };
      reader.readAsDataURL(blob);
    });
  }

  // ------------------------------------------------------------------ colors

  function activateColors(bar) {
    var meta = document.querySelector('meta[name="editor-colors"]');
    if (!meta) return false;
    var vars = meta.content.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (!vars.length) return false;
    var sheetMeta = document.querySelector('meta[name="editor-stylesheet"]');
    var stylesheet = sheetMeta ? sheetMeta.content.trim() : 'styles.css';

    var toggle = button('Colors');
    bar.slot.appendChild(toggle);

    var panel = document.createElement('div');
    panel.setAttribute('data-site-editor', 'colors');
    panel.style.cssText = 'position:fixed;bottom:78px;right:22px;z-index:2147483000;background:' + INK + ';border:1px solid ' + LINE +
      ';border-radius:12px;padding:14px;display:none;flex-direction:column;gap:10px;min-width:210px;' +
      'box-shadow:0 6px 30px rgba(0,0,0,.35);font:13px/1.2 ' + FONT + ';color:' + PEARL + ';';
    document.body.appendChild(panel);
    toggle.addEventListener('click', function () { panel.style.display = panel.style.display === 'none' ? 'flex' : 'none'; });

    vars.forEach(function (name) {
      var row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;margin:0;color:' + PEARL + ';font:13px/1.2 ' + FONT + ';cursor:pointer;';
      var swatch = document.createElement('input');
      swatch.type = 'color';
      swatch.style.cssText = 'width:30px;height:30px;border:1px solid ' + LINE + ';border-radius:6px;cursor:pointer;background:none;padding:0;flex:none;';
      swatch.value = toHex(getComputedStyle(document.documentElement).getPropertyValue(name).trim()) || '#000000';
      var label = document.createElement('span');
      label.textContent = name.replace(/^--/, '').replace(/[-_]+/g, ' ');
      label.style.cssText = 'flex:1;text-transform:capitalize;';
      var note = document.createElement('span');
      note.style.cssText = 'font-size:11px;color:' + MUTED + ';min-width:42px;text-align:right;';
      swatch.addEventListener('input', function () { document.documentElement.style.setProperty(name, swatch.value); });
      swatch.addEventListener('change', function () {
        note.textContent = 'Saving';
        call('colors', { stylesheet: stylesheet, changes: [{ variable: name, value: swatch.value }] }).then(function (data) {
          note.textContent = data.ok ? 'Saved' : 'Not saved';
          if (data.ok) bar.say(savedMessage(), true); else bar.say(data.error || 'The color was not saved.');
          setTimeout(function () { note.textContent = ''; }, 2500);
        }).catch(function () { note.textContent = 'Not saved'; });
      });
      row.appendChild(swatch); row.appendChild(label); row.appendChild(note);
      panel.appendChild(row);
    });
    return true;
  }

  function toHex(value) {
    if (!value) return null;
    if (value.charAt(0) === '#') {
      return value.length === 4 ? '#' + value[1] + value[1] + value[2] + value[2] + value[3] + value[3] : value.slice(0, 7);
    }
    var m = value.match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/);
    if (!m) return null;
    var pair = function (n) { return ('0' + parseInt(n, 10).toString(16)).slice(-2); };
    return '#' + pair(m[1]) + pair(m[2]) + pair(m[3]);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
