@echo off
setlocal EnableExtensions

REM StrawLabs local development launcher (Windows)
REM - Checks Node.js/npm and installs project dependencies if missing
REM - Creates .env for local SQLite if missing
REM - Builds shared package, syncs SQLite schema, generates Prisma client, seeds defaults
REM - Starts API and Web dev servers and opens the browser
REM Usage: run-local.bat [--check]
REM   --check  run all checks/setup but do not start the servers

cd /d "%~dp0"

echo ==========================================
echo   StrawLabs - Local Development Launcher
echo ==========================================
echo.

set "CHECK_ONLY=0"
if /i "%~1"=="--check" set "CHECK_ONLY=1"

REM --- 1. Check Node.js and npm ---
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo         Install Node.js 20 LTS from https://nodejs.org/ and rerun this script.
  goto :error
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm is not installed or not in PATH.
  echo         Reinstall Node.js and rerun this script.
  goto :error
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
for /f "delims=" %%v in ('npm -v') do set "NPM_VER=%%v"
for /f "delims=" %%v in ('node -p "process.versions.node.split('.')[0]"') do set "NODE_MAJOR=%%v"
echo [OK] Node.js %NODE_VER%
echo [OK] npm %NPM_VER%
if %NODE_MAJOR% LSS 20 (
  echo [ERROR] Node.js 20 or newer is required. Found %NODE_VER%.
  goto :error
)

REM --- 2. Check/install dependencies ---
set "NEED_INSTALL=0"
if not exist "node_modules\" set "NEED_INSTALL=1"
if not exist "node_modules\.bin\tsx.cmd" set "NEED_INSTALL=1"
if not exist "apps\api\node_modules\" set "NEED_INSTALL=1"
if not exist "apps\web\node_modules\" set "NEED_INSTALL=1"
if not exist "node_modules\.prisma\client\index.js" set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="1" (
  echo [INFO] Dependencies missing or incomplete. Running npm install...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    goto :error
  )
  echo [OK] Dependencies installed.
) else (
  echo [OK] Dependencies found.
)

REM --- 3. Ensure .env exists for local SQLite ---
if not exist ".env" (
  if exist ".env.example" (
    copy /Y ".env.example" ".env" >nul
    powershell -NoProfile -Command "(Get-Content '.env') -replace '^DATABASE_URL=.*', 'DATABASE_URL=file:./dev.db' | Set-Content '.env'"
    echo [INFO] Created .env from .env.example with SQLite DATABASE_URL.
    echo [WARN] Local dev secrets are in use. Replace them before any public deployment.
  ) else (
    echo [ERROR] .env and .env.example are missing.
    goto :error
  )
) else (
  echo [OK] .env found.
)

REM --- 4. Check ports before Prisma generate/start ---
netstat -ano | findstr ":4000 " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo [ERROR] Port 4000 is already in use. Close the running API server and retry.
  goto :error
)
netstat -ano | findstr ":5173 " | findstr "LISTENING" >nul
if not errorlevel 1 (
  echo [ERROR] Port 5173 is already in use. Close the running Web server and retry.
  goto :error
)

REM --- 5. Build shared package ---
echo [INFO] Building shared package...
call npm run build:shared
if errorlevel 1 (
  echo [ERROR] Shared package build failed.
  goto :error
)

REM --- 6. Sync SQLite schema, generate Prisma client, push schema, seed defaults ---
echo [INFO] Generating Prisma client for SQLite...
call npm run db:generate:sqlite
if errorlevel 1 (
  echo [ERROR] Prisma client generation failed.
  goto :error
)
echo [INFO] Pushing SQLite schema...
call npm run db:push:sqlite
if errorlevel 1 (
  echo [ERROR] SQLite schema push failed.
  goto :error
)
echo [INFO] Seeding default roles, categories, achievements, pages and settings...
call npm run db:seed
if errorlevel 1 (
  echo [WARN] Seed step failed. Continuing, but default pages may be missing.
)

if "%CHECK_ONLY%"=="1" (
  echo.
  echo [OK] Check-only mode complete. All dependencies and setup are ready.
  exit /b 0
)

REM --- 7. Start API and Web dev servers ---
echo.
echo [INFO] Starting StrawLabs dev servers...
echo        API: http://127.0.0.1:4000
echo        Web: http://localhost:5173
echo.
echo Two terminal windows will open. Close them to stop the servers.
echo.

start "StrawLabs API" /D "%~dp0" cmd /k "npm run dev:api"
start "StrawLabs Web" /D "%~dp0" cmd /k "npm run dev:web"

timeout /t 3 /nobreak >nul
start "" "http://localhost:5173"

echo [OK] Launch commands issued. Browser opening http://localhost:5173.
echo If the web app loads but API calls fail, check the StrawLabs API window.
echo.
pause
exit /b 0

:error
echo.
echo Launcher stopped due to an error.
if not "%CHECK_ONLY%"=="1" pause
exit /b 1
