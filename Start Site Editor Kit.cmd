@echo off
rem Double-click to start Site Editor Kit on Windows. It opens the sample site in your browser with the edit bar on.
rem Keep this window open while you use the page; close it to stop.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Site Editor Kit needs Node 20 or later. Install it from https://nodejs.org, then double-click this file again.
  pause
  exit /b 1
)
node bin\editor.mjs serve --open
pause
