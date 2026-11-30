@echo off
rem Abre UndreoCol en el navegador, en la dirección configurada (no necesita administrador).
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c = Get-Content -Raw '%~dp0datos\config\instalacion.json' | ConvertFrom-Json; $p = if ([int]$c.puerto_https -eq 443) { '' } else { ':' + $c.puerto_https }; Start-Process ('https://' + $c.ip + $p + '/login')"
