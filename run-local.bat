@echo off
setlocal EnableExtensions

REM StrawLabs local development launcher (Windows)
REM - Checks system dependencies (Node.js/npm)
REM - Installs project dependencies if missing
REM - Prepares .env and local SQLite DB if needed
REM - Starts API and Web dev servers

cd /d "%~dp0"

echo ==========================================
echo   StrawLabs - Local Development Launcher
echo ==========================================
echo.

REM --- Check system dependencies ---
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not in PATH.
  echo Install Node.js LTS from https://nodejs.org/ and rerun this script.
  goto :error
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm is not installed or not in PATH.
  echo Reinstall Node.js LTS from https://nodejs.org/ and rerun this script.
  goto :error
)

for /f "delims=" %%v in ('node -v') do set NODE_VER=%%v
for /f "delims=" %%v in ('npm -v') do set NPM_VER=%%v
echo [OK] Node.js %NODE_VER%
echo [OK] npm %NPM_VER%
echo.

REM --- Install project dependencies if missing ---
if not exist "node_modules\" (
  echo [INFO] node_modules not found. Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    goto :error
  )
) else (
  echo [OK] node_modules found.
)

REM --- Ensure .env exists ---
if not exist ".env" (
  if exist ".env.example" (
    echo [INFO] .env not found. Copying from .env.example...
    copy /Y ".env.example" ".env" >nul
    echo [WARN] .env was created from .env.example.
    echo        Please edit .env and set strong secrets before real use:
    echo        SESSION_SECRET, FLAG_ENCRYPTION_KEY, FLAG_HMAC_PEPPER
    echo        For local SQLite dev, set DATABASE_URL="file:./dev.db"
    echo.
  ) else (
    echo [WARN] .env and .env.example not found. Continuing...
  )
) else (
  echo [OK] .env found.
)

REM --- Build shared package ---
echo [INFO] Building shared package...
call npm run -w packages/shared build
if errorlevel 1 (
  echo [ERROR] Shared package build failed.
  goto :error
)

REM --- Prepare local SQLite database if dev.db missing ---
if not exist "apps\api\prisma\dev.db" (
  echo [INFO] Local SQLite dev.db not found. Generating Prisma client and pushing schema...
  call npm run db:generate:sqlite
  if errorlevel 1 (
    echo [ERROR] db:generate:sqlite failed.
    goto :error
  )
  call npm run db:push:sqlite
  if errorlevel 1 (
    echo [ERROR] db:push:sqlite failed.
    goto :error
  )
  echo [INFO] Optional: run "npm run db:seed" if you want seed data.
) else (
  echo [OK] Local SQLite dev.db found.
  echo [INFO] Ensuring Prisma client is generated...
  call npm run db:generate:sqlite
  if errorlevel 1 (
    echo [ERROR] db:generate:sqlite failed.
    goto :error
  )
)

echo.
echo [INFO] Starting StrawLabs dev servers...
echo        API: http://127.0.0.1:4000
echo        Web: http://localhost:5173
echo.
echo Two terminal windows will open (API and Web). Close them to stop servers.
echo.

start "StrawLabs API" /D "%~dp0" cmd /k "npm run dev:api"
start "StrawLabs Web" /D "%~dp0" cmd /k "npm run dev:web"

echo [OK] Launch commands issued.
echo If the web app loads but API calls fail, check the StrawLabs API window.
echo.
pause
exit /b 0

:error
echo.
echo Launcher stopped due to an error.
pause
exit /b 1
