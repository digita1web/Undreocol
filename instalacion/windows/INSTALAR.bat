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
echo  UndreoCol - Instalacion
echo  =======================
echo.
echo   1) Instalar por primera vez en este PC
echo   2) Instalar en un PC NUEVO y restaurar los datos desde una copia de seguridad
echo.
choice /c 12 /n /m "Elija 1 o 2: "
if errorlevel 2 (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\instalar.ps1" -Restaurar
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\instalar.ps1"
)
echo.
pause
