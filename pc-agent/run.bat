@echo off
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
  echo Criando ambiente Python do MouseWifi Agent...
  python -m venv .venv
  if errorlevel 1 (
    echo Erro: Python 3.10+ nao encontrado no PATH. Instale em https://python.org
    pause
    exit /b 1
  )
  ".venv\Scripts\pip.exe" install --upgrade pip
  ".venv\Scripts\pip.exe" install -r requirements.txt
)

".venv\Scripts\python.exe" launcher.py %*
pause
