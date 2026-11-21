@echo off
setlocal
cd /d "%~dp0"
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Pidiendo permisos de administrador...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
chcp 65001 >nul
echo ATENCION: se mostraran las claves en pantalla. Que nadie mas las vea.
pause
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\configurar-copias.ps1" -MostrarClaves
echo.
pause
