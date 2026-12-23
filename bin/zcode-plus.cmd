@echo off
setlocal
set "DIR=%~dp0"
set "SCRIPT=%~dp0zcode-plus.mjs"
set "APP="
if defined ZCODE_APP_PATH set "APP=%ZCODE_APP_PATH%"
if not defined APP if exist "%LOCALAPPDATA%\Programs\ZCode\ZCode.exe" set "APP=%LOCALAPPDATA%\Programs\ZCode\ZCode.exe"
if not defined APP if exist "%LOCALAPPDATA%\ZCode\ZCode.exe" set "APP=%LOCALAPPDATA%\ZCode\ZCode.exe"
if not defined APP if defined ProgramFiles if exist "%ProgramFiles%\ZCode\ZCode.exe" set "APP=%ProgramFiles%\ZCode\ZCode.exe"
if not defined APP if defined ProgramFiles(x86) if exist "%ProgramFiles(x86)%\ZCode\ZCode.exe" set "APP=%ProgramFiles(x86)%\ZCode\ZCode.exe"
if not defined APP if defined ProgramW6432 if exist "%ProgramW6432%\ZCode\ZCode.exe" set "APP=%ProgramW6432%\ZCode\ZCode.exe"
if not defined APP goto :usenode
set "ELECTRON_RUN_AS_NODE=1"
"%APP%" "%SCRIPT%" %*
exit /b %ERRORLEVEL%
:usenode
where node >nul 2>nul
if errorlevel 1 (
  echo zcode-plus: ZCode not found. Set ZCODE_APP_PATH to ZCode.exe ^(or install Node.js ^>= 22^).
  exit /b 1
)
node "%SCRIPT%" %*
exit /b %ERRORLEVEL%
