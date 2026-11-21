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
echo.
echo  Se instalara la version nueva. Antes se hace una copia de seguridad.
echo  Sus datos y fotos NO se tocan.
echo.
pause
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\actualizar.ps1"
echo.
pause
