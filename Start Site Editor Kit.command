#!/bin/bash
# Double-click to start Site Editor Kit on macOS. It opens the sample site in your browser with the edit bar on.
# Keep this window open while you use the page; close it to stop.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "Site Editor Kit needs Node 20 or later. Install it from https://nodejs.org, then double-click this file again."
  read -r -p "Press Return to close."
  exit 1
fi
node bin/editor.mjs serve --open
read -r -p "Site Editor Kit stopped. Press Return to close."
