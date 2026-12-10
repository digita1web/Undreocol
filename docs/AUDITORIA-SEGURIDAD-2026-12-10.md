# Auditoría de seguridad — 2026-12-10

Auditoría previa a publicar el **acceso por datos móviles (túnel de Cloudflare)**, el servidor de licencias con túneles automáticos y el APK nuevo. Se hizo con herramientas estándar de código abierto y se puede **repetir antes de cada versión** con `scripts/auditoria/auditar.sh` (ver abajo). Todo se probó contra `127.0.0.1` o contra el repositorio; **nada se atacó en internet ni en Cloudflare**.

## Resultado en una frase

Se encontraron y corrigieron **3 problemas reales** (uno crítico en el APK, uno de información en el servidor web y uno de dependencias de PHP), más 2 mejoras de endurecimiento. Al final: 0 secretos, 0 vulnerabilidades en lo que viaja al usuario, 398 intentos de saltarse el filtro del túnel bloqueados y 0 alertas de escaneo dinámico.

## Herramientas (todas con huella SHA-256 verificada al descargarlas)

| Qué se revisó | Herramienta | Licencia |
|---|---|---|
| Secretos en **todo el historial de git** (143 commits; el repositorio es público) | gitleaks 8.30.1 | MIT |
| Dependencias con vulnerabilidades conocidas (4 archivos de bloqueo) | osv-scanner 2.7.1 (OSV.dev), `npm audit`, `composer audit` | Apache-2.0 |
| Secretos y configuración peligrosa en archivos | trivy 0.77.0 | Apache-2.0 |
| Análisis estático de JS, PHP y Python | semgrep (p/security-audit, p/owasp-top-ten, p/secrets, p/javascript, p/php, p/python) | LGPL-2.1 |
| Scripts de PowerShell | PSScriptAnalyzer 1.25.0 | MIT |
| Scripts de shell | shellcheck | GPL (solo como herramienta) |
| Escaneo de vulnerabilidades web del túnel | nuclei 3.11.1 + plantillas 10.5.4 | MIT |
| Escaneo dinámico **activo** (inyección, XSS, recorrido de rutas…) | OWASP ZAP 2.17.1 | Apache-2.0 |
| Evasión del filtro del túnel | batería propia `instalacion/pruebas/auditoria_tunel.py` (398 comprobaciones) | — |
| Pruebas unitarias del servicio y de la lógica | Pester 6.3, PHPUnit, JVM | Apache-2.0 / BSD |

## Hallazgos y correcciones

| # | Gravedad | Hallazgo | Corrección |
|---|---|---|---|
| 1 | **Crítica** (CVSS 9.3) | **APK**: Capacitor 8.3.8 permitía cargar contenido remoto con el origen de la app por la ruta interna del proxy HTTP (GHSA-rvm3-566m-v7fv). Explotable solo si el usuario abre un enlace malicioso dentro de la app (la nuestra no muestra enlaces de terceros), pero era un componente crítico del APK. | Capacitor 8.6.3 (misma rama). `npm audit` de producción: 0. Las 31 comprobaciones nativas de confianza del certificado pasan. **El APK debe reconstruirse y publicarse para que llegue a los celulares.** |
| 2 | Media | **PHP/Laravel**: Laravel 12.75.0 con 6 avisos (cabecera `X-Forwarded-Prefix`, redirección abierta, `whereRelation`, memoria en validación) y Guzzle 7.15.5 con 5 avisos. `osv-scanner` no los tenía aún (publicados el 2026-12-09): los detectó `composer audit`. | Laravel 12.77.0 y Guzzle 7.18.0 (antes 12.75.0 y 7.15.5). `composer audit`: sin avisos. 209 pruebas del servidor pasan. |
| 3 | Baja | **Divulgación de versión**: el túnel respondía `X-Powered-By: PHP/8.4.23`. | `-X-Powered-By` en Caddy (sitio local y del túnel) y `expose_php = Off` en `php.ini`. |
| 4 | Baja | `/api/*` sin la cabecera `Accept: application/json` respondía **500 en HTML** en vez de 401 (Laravel buscaba una ruta `login` inexistente): un sondeo desde internet veía errores internos. | Todo `/api/*` responde JSON; la autenticación nunca redirige. 2 pruebas nuevas. |
| 5 | Informativa | Faltaban cabeceras de seguridad en el túnel (CSP, X-Frame-Options, Permissions-Policy, HSTS, COOP, CORP, X-Permitted-Cross-Domain-Policies). | Agregadas; la auditoría las exige. (Queda sin poner COEP: no aplica a una API JSON.) |
| 6 | Baja | Archivo `be/Dockerfile` heredado viajaba dentro del instalador sin hacer falta. | Excluido del paquete. |
| 7 | Baja | 9 avisos en **herramientas de desarrollo** (`cross-spawn`, `glob`, `minimatch`, `terser`, `ws`). | 5 corregidos (`npm audit fix`, `tar` fijado por `overrides`). Quedan 4 «medios» (`glob`/`minimatch` dentro de `vite-plugin-pwa`, solo al compilar, sin entradas de terceros): aceptados con fecha 2027-03-10 en `osv-scanner.toml`. |

## Lo que se probó y salió bien

- **Secretos:** 0 reales en los 143 commits. 6 coincidencias de gitleaks revisadas a mano: contraseñas fijas de pruebas de QA, una contraseña de ejemplo de un test, la definición de un tipo (`token: string`) y la clave pública de Reverb heredada (no se usa). Quedan documentadas en `.gitleaksignore`. No hay llaves privadas, `.env` del servidor ni tokens en git.
- **Evasión del túnel (398 comprobaciones, 0 fallas):** recorrido de rutas con todas las codificaciones (`..`, `%2e%2e`, doble codificación, `..;/`, barra invertida, bytes nulos, UTF-8 sobrelargo), mayúsculas, dobles barras, rutas prohibidas (`/api/admin`, `/api/publik`, `/storage`, `/ca.crt`, `/app.apk`, `.env`, `.git`, `vendor`, `artisan`, depuradores), 13 métodos HTTP y sustitución de método, cabeceras de reescritura (`X-Original-URL`…), `Host` falsos, línea de petición en forma absoluta, HTTP/0.9, contrabando de peticiones (CL.TE, TE ofuscado, dos `Content-Length`), direcciones y cabeceras enormes, cuerpos de 20 MB con y sin `Content-Length`, inyección CRLF, información en errores. **Nada llega a Laravel salvo la API del lector.**
- **Servidor de licencias:** XSS guardado (nombre del acueducto y del equipo con `<script>` y `<img onerror>`), inyección SQL (identificador y nombre del túnel), CSRF, páginas sin sesión, redirecciones abiertas, CSP con nonce, el token de túnel ausente de la base y de los registros.
- **nuclei:** 0 hallazgos relevantes en el túnel (como mucho, la cabecera informativa COEP). Los hallazgos de Redis/MariaDB que aparecen en la salida son servicios del equipo de desarrollo y **no forman parte de UndreoCol**.
- **OWASP ZAP (escaneo activo, con un lector ya ingresado):** 0 alertas. Atacó la API del lector por el túnel con unas 700 peticiones POST (ingreso, emparejamiento, lecturas, sincronización, recibos, medidores); los límites de intentos de la aplicación respondieron 429 como debían.

## Límites de esta auditoría (lo que NO cubre)

- **No se probó Cloudflare real ni un PC con Windows real.** El filtro del túnel se probó con Caddy y Laravel reales en Linux; el servicio de Windows se probó con simulaciones (Anexo A de `docs/INSTALACION-WINDOWS.md`).
- **ZAP** se limitó a 12 minutos, un hilo y el ritmo que permiten los límites de intentos; no incluyó las rutas que suben archivos (fotos, firmas), que se cubrieron con la batería propia (tamaños, métodos, rutas) pero no con ZAP.
- **La configuración de la zona de Cloudflare** (Bot Fight Mode, regla de límite de peticiones para `/api/auth/*`) no se automatiza ni se puede auditar desde aquí: queda como recomendación en HARNESS §8.9c.
- **La app web del administrador** (el panel de la oficina, solo en la red local) no se escaneó con ZAP; no sale por el túnel.
- Un servidor de pruebas contra el servidor de licencias real **no** se escaneó con herramientas ofensivas, solo con sus pruebas propias de seguridad y con `semgrep`.

## Cómo repetirla

```bash
scripts/auditoria/auditar.sh rapida      # ~5 min: secretos, dependencias, trivy y semgrep
NUCLEI=<ruta> ZAP_SH=<ruta>/zap.sh ZAP_HOME=<carpeta> scripts/auditoria/auditar.sh   # completa, con el túnel
```

Los falsos positivos y riesgos aceptados están en `.gitleaksignore`, `.trivyignore` y `osv-scanner.toml` (cada uno con su motivo y, si aplica, fecha de revisión).
