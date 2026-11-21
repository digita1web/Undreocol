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
echo  Restaurar datos desde una copia de seguridad.
echo  Los datos actuales NO se borran: se guardan en una carpeta "anterior-..." dentro de datos.
echo  Necesita la CLAVE de cifrado (la hoja de papel de la oficina).
echo.
pause
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\restaurar.ps1" -Forzar
echo.
pause
