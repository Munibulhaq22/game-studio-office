@echo off
setlocal
title The Office
cd /d "%~dp0"
if not exist "office\server.py" goto unzip

set "PY="
python -c "import sys; sys.exit(sys.version_info < (3, 12))" >nul 2>nul && set "PY=python"
if not defined PY py -3 -c "import sys; sys.exit(sys.version_info < (3, 12))" >nul 2>nul && set "PY=py -3"
if not defined PY goto nopython
%PY% -B -c "import sys; sys.path.insert(0, 'office'); import studio; sys.exit(not studio.find_claude())" >nul 2>nul
if errorlevel 1 goto noclaude

%PY% office\server.py 4777 --open
if errorlevel 1 pause
exit /b

:unzip
echo Please unzip first: right-click the zip file, choose "Extract All",
echo then open start-office in the new folder.
goto stop

:nopython
echo The office needs Python 3.12 or newer. It is free.
choice /c YN /m "Install it now"
if errorlevel 2 goto stop
winget install --id Python.Python.3.13 -e --source winget
goto again

:noclaude
echo The office needs Claude Code, made by Anthropic.
choice /c YN /m "Install it now"
if errorlevel 2 goto stop
winget install --id Anthropic.ClaudeCode -e --source winget
goto again

:again
echo.
echo If the install worked, close this window and open start-office again.
:stop
pause
exit /b 1
