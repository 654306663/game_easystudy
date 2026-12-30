@echo off
setlocal
cd /d "%~dp0app"
echo.
echo  ============================================
echo   Xingya Island - local launcher
echo  ============================================
echo.
where npm >nul 2>nul
if errorlevel 1 (
  echo [Xingya] Node.js / npm was not found.
  echo Please install Node.js 20 or newer from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo [Xingya] First run: installing dependencies...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [Xingya] npm install failed. Check your network and try again.
    pause
    exit /b 1
  )
)
if not exist "dist\index.html" (
  echo [Xingya] Building the app...
  call npm run build
  if errorlevel 1 (
    echo [Xingya] Build failed. See the messages above.
    pause
    exit /b 1
  )
)
echo [Xingya] Starting local server at http://127.0.0.1:4173/
echo [Xingya] Keep this window open. Close it or press Ctrl+C to stop the server.
echo.
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 3; Start-Process 'http://127.0.0.1:4173/'"
call npm run preview -- --strictPort
if errorlevel 1 (
  echo.
  echo [Xingya] Preview server exited. Port 4173 may already be in use.
  echo If Xingya Island is already running, simply open http://127.0.0.1:4173/ in your browser.
  pause
)