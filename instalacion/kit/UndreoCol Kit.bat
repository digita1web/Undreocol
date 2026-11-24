@echo off
rem UndreoCol · Kit del técnico. Doble clic: pide permiso de administrador y abre el menú.
setlocal
cd /d "%~dp0"
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Pidiendo permisos de administrador...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
chcp 65001 >nul
title UndreoCol - Kit del tecnico
mode con: cols=100 lines=40
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0kit\kit.ps1" -Kit "%~dp0."
