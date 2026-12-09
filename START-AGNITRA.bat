@echo off
setlocal
title AGNITRA — browser simulation
cd /d "%~dp0"

if exist "%~dp0portable\index.html" (
  start "" "%~dp0portable\index.html"
  goto :end
)

where node >nul 2>nul
if errorlevel 1 goto :node_missing

if exist "%~dp0node_modules\vite\bin\vite.js" (
  echo Starting the locally bundled AGNITRA app...
  call node "%~dp0node_modules\vite\bin\vite.js" --host 127.0.0.1 --open
  goto :end
)

echo Starting the lightweight browser preview...
echo This preview uses Three.js from its official CDN. Internet is needed unless you build the offline portable version.
echo Keep this window open while using AGNITRA. Press Ctrl+C to stop the preview.
echo.
node "%~dp0preview.mjs"
goto :end

:node_missing
echo Node.js LTS is required for the source preview.
echo Download the official Windows LTS installer from https://nodejs.org/en/download/
start "" "https://nodejs.org/en/download/"
goto :end

:end
endlocal
