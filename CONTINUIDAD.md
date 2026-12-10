# CONTINUIDAD — dónde vamos y por dónde seguir

Estado vivo de UndreoCol. **Se actualiza al cerrar cada sesión de trabajo**, en el mismo commit que el trabajo. Para retomar, se lee primero este archivo, después [HARNESS.md](HARNESS.md) (cómo se trabaja y se verifica) y [CHANGELOG.md](CHANGELOG.md) (qué cambió).

**Última actualización:** 2026-12-10 (README rehecho con capturas del sistema (`scripts/capturas/regenerar.sh`), defecto visual de la página pública corregido y documentación al día. Antes: auditoría de seguridad con herramientas estándar (docs/AUDITORIA-SEGURIDAD-2026-12-10.md): APK con Capacitor 8.6.3 por una vulnerabilidad crítica, Laravel 12.77, aviso al panel mientras se usa el sistema; **hay que desplegar el servidor de licencias, subir y publicar** (ver el bloque «Lo que le toca» del cierre). Antes: túneles automáticos desde el panel del proveedor y por internet solo la API del lector; sin publicar ni desplegar. Antes: instalador con cloudflared como servicio y APK con icono nuevo; sin publicar. Antes: página pública: sección de descarga en tarjetas Windows/Android con huellas SHA‑256 y botón «Copiar», solo `landing/`; sin publicar. Antes, 2026-12-09: auditoría de calidad con Playwright: 14 fallas corregidas, ver §8. Antes, 2026-12-06: manzana nueva desde el celular; documentación pública reescrita en primera persona; página con la versión completa e instaladores viejos quitados. Antes, 2026-12-05 noche: cámara con semáforo y foto automática, serie en el detalle del suscriptor; ver §8. Antes: auditoría y prueba de carga: 2 cajeros a la vez daban «database is locked» → transacciones IMMEDIATE; fotos `/storage` rotas en Windows → Caddy las sirve; librerías con avisos de seguridad al día; rutas OTP sin uso quitadas; «Descargar versión nueva» con barra e «Instalar ahora» al momento en Ajustes; sin publicar, ver §8. Antes ese día: v2026.12.05 publicada por el usuario: Lectores con errores visibles y aviso de versión nueva; después, sin publicar: **menos memoria para PC de 4 GB** —modo liviano, 2 procesos PHP, portada liviana—, el botón de la página baja siempre la última versión y la sincronización ya no deja nada esperando; todo probado, ver §8. Antes, 2026-11-30: panel del proveedor en tiempo real: «Centro de control» con WebSocket y latido de cada PC; hecho y probado en local, **falta publicarlo** con `servidor-licencias/desplegar.sh`; antes: zonas escritas por el administrador y portada con «Ingresar»; sin publicar).

---

## 1. Resumen en 30 segundos

- **UndreoCol** es el sistema para acueductos comunitarios de Colombia, **software propietario de Mateo Castro**, de uso por suscripción (el acueducto activa su PC con un correo y una contraseña que entrega Mateo), construido sobre la base de PAMSIMAS (MIT; su aviso se conserva en THIRD-PARTY-NOTICES.md).
- **Ya funciona:** interfaz en español, factura editable (1, 2 o 4 por hoja carta, con el logo, los datos y el color de cada acueducto), **pago en la oficina** (Nequi, Daviplata, transferencia), app del lector **sin señal** con **foto obligatoria y OCR**, **app de Android (APK)** con emparejamiento por QR, **licencia por suscripción**, **panel del proveedor en tiempo real**, **instalador `.exe`** para Windows con copias cifradas, **acceso por datos móviles** (túnel de Cloudflare) y **página pública** con descarga y contacto.
- **Publicado (2026-12-10):** versión **2026.12.10-2** en [Releases](https://github.com/digita1web/Undreocol/releases) (instalador, app de Android con huella `97fee108…`, actualización automática firmada), página en <https://digita1web.github.io/Undreocol/> y **panel de licencias** en <https://undreocol-licencias.undreocol-servidor-licencias.workers.dev/panel> (desplegado con los túneles automáticos). **Ya está en uso con un acueducto real** (Hidrores del SUR, PC con Windows).
- **Auditoría de seguridad (2026-12-10):** hecha con herramientas estándar ([docs/AUDITORIA-SEGURIDAD-2026-12-10.md](docs/AUDITORIA-SEGURIDAD-2026-12-10.md)); 3 problemas reales corregidos (uno crítico en el APK), 0 pendientes. Se repite antes de cada versión con `scripts/auditoria/auditar.sh`.
- **Lo siguiente:** (1) probar el **servicio del túnel en un PC Windows real con un túnel real** y el **APK en celulares Android reales** (Anexo A de [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md)); (2) que el PC del acueducto en uso se actualice a la 2026.12.10-2 (trae el aviso al panel mientras se usa el sistema y el APK corregido); (3) revocar el token de API de las pruebas del 2026-12-09 en Cloudflare. Todo lo demás está probado en Linux, en Wine y en una máquina virtual con Windows 10.
- **Respaldo:** el código está en GitHub y el CI pasa en verde (ver §5.1).

---

## 2. Hoja de ruta

| # | Punto | Estado |
|---|---|---|
| 1 | Marca UndreoCol, recibo editable, logo, interfaz 100 % en español | ✅ Hecho |
| 2a | Pagos en oficina (Nequi, Daviplata, transferencia; efectivo opcional) y lector solo de lecturas | ✅ Hecho |
| 2b | Seguridad: sin contraseñas por defecto, contraseña propia del lector, cambio obligatorio al primer ingreso, dependencias sin avisos | ✅ Hecho |
| 3 | App del lector **sin conexión**: descarga de ruta, cola en el celular, sincronización idempotente (sin duplicados) y revisión de conflictos | ✅ Hecho (probado con la red cortada en navegador real) |
| 4 | Foto obligatoria + OCR offline (Tesseract.js) ajustado al medidor **Rain Meter LXSG‑13D1** (solo rodillos negros = m³; rodillo dudoso resaltado); el lector confirma | ✅ Hecho (probado sin red en navegador real; falta medir precisión con fotos reales, §5.2) |
| 5 | Instalación en el **PC Windows** de la oficina: paquete + `INSTALAR.bat`, arranque automático, **HTTPS local** con CA propia (Caddy), copias **cifradas** a USB y Cloudflare R2, restauración y actualización | 🟡 **Hecho y probado en Linux**; falta la verificación manual en Windows real, con Android real y con R2 real (HARNESS §8.5) |
| 8a | **Comercial:** licencia propietaria y clave de suscripción (aviso, gracia, solo consulta) | ✅ Hecho (2026-11-21) |
| 8b | **Instalador `.exe`** como un programa común (asistente, correo y contraseña del acueducto o clave, accesos directos, actualizar, desinstalar conservando datos) | 🟡 Publicado y verificado en Linux/Wine. Windows: instalado en una máquina virtual Windows 10 (2026-11-28, ver §8); en un PC con Windows 11 lo bloqueó el Control Inteligente de Aplicaciones (falta la firma, §5.5). **Falta el Anexo A completo en un PC real** |
| 8c | **Página pública** con GitHub Pages: descarga del instalador y contacto por WhatsApp y correo. El repositorio de código sigue **público** con [AVISO-LEGAL.md](AVISO-LEGAL.md) (decisión del usuario) | ✅ Publicada en <https://digita1web.github.io/Undreocol/> (falta el formulario: ID de Formspree) |
| 8d | Factura V2 (1, 2 o 4 por hoja carta, color por acueducto) y gestor de licencias con ventanas | ✅ Hecho (2026-11-21) |
| 8e | **Conectar celulares fácil, camino A:** código QR en *Conectar un celular*, guía en el celular con «Comprobar» y botón «Instalar app» | ✅ Hecho (2026-11-22); falta probarlo en Android real |
| 8f | **Licencias con correo y contraseña:** panel de licencias en línea (Cloudflare Workers + D1, gratis), activación en el instalador y en Ajustes, renovación automática, licencia atada al PC | ✅ Publicado (2026-11-22): panel en <https://undreocol-licencias.undreocol-servidor-licencias.workers.dev/panel> (usuario `mateo`), probado de punta a punta con la llave real; falta probarlo en un PC Windows real |
| 8g | **Actualizaciones automáticas (OTA):** aviso y «Actualizar ahora» en Ajustes, opción de noche, paquete firmado con la llave maestra y servido gratis por GitHub; HTTPS de PHP con los certificados de Windows | 🟡 Hecho y probado en Linux (2026-11-22); falta probar en Windows real. Funciona desde la primera versión que lo trae: los PC instalados antes se actualizan una última vez con el instalador |
| 8h | **Kit del técnico en USB:** instalar sin internet y sin ventanas, licencia por el tiempo contratado desde el panel, diagnosticar y reparar, acta de entrega, diagnóstico para soporte | 🟡 Hecho y probado en Linux (2026-11-24); falta probar en Windows real y publicar el servidor (`servidor-licencias/desplegar.sh`) para el botón «Licencia para instalar sin internet» |
| 8i | **Panel de licencias:** verificación en dos pasos (app del celular), salud de cada PC (versión, copias, disco) y copia semanal de la base con restauración | ✅ Servidor publicado y probado en producción (2026-11-24, cuenta fija en `wrangler.toml`). Falta: que el usuario active la verificación en «Seguridad» y publicar la v2026.11.24-2 (los PC reportan la salud) |
| 8j | **Panel en tiempo real (Centro de control):** latido de cada PC cada 10 min, WebSocket (Durable Object gratis), alertas y «Lo que pasa ahora»; D1 casi sin escrituras | 🟡 Hecho y probado en local (servidor y navegador real, 2026-11-30). **Falta:** `servidor-licencias/desplegar.sh` (publica el servidor) y la versión nueva en los PC (los PC viejos no mandan latido hasta actualizarse) |
| 9a | **«Enviar recibo» al suscriptor por WhatsApp o correo, fase 1:** autorización de datos con firma en pantalla (o de palabra con testigo), celular/correo guardados, funciona sin señal, el administrador puede retirarla | ✅ Publicado en la v2026.11.25; probado con la red cortada en navegador |
| 9b | **«Enviar recibo», fase 2:** generar el recibo en el celular y enviarlo por **WhatsApp** (texto, `wa.me`) y correo; registro de envíos (`receipt_shares`) y botón en el detalle | ✅ Publicado en la v2026.11.29; probado en navegador con y sin red (ver §8b). Falta en celulares reales |
| 9c | **App del lector (APK, Capacitor):** una sola APK para todos los acueductos, sin instalar certificados; el lector escanea un QR (dirección del PC + huella de la CA + código de un solo uso). Backend, pantalla de emparejamiento, QR del administrador, Caddy (`/app.apk`), APK firmado y pruebas hechos (2026-12-09; ver HARNESS §8.8). **Publicación en la web preparada (2026-12-09, a pedido del usuario):** `scripts/publicar_version.sh` sube `UndreoCol-Lector.apk` (+ `.sha256`) a la publicación fija «instalador» tras comprobar su firma con apksigner; la página muestra el botón «Descargar la app del lector» con su huella **solo si el archivo ya está publicado**; «Conectar un celular» muestra la huella del APK de ese PC para compararla. | 🟡 **Publicado el 2026-12-10** (con ícono propio de UndreoCol desde esa fecha y **Capacitor 8.6.3** por una vulnerabilidad crítica de 8.3.8; revisión de `ConfianzaNucleo.java` con semgrep y a mano: la confianza total solo baja `/ca.crt` y luego se exige la huella del QR). **Pendiente:** (a) **probar en un celular Android real** (emparejar, trabajar sin señal, subir fotos con `CapacitorHttp`); (b) **respaldar la llave de firma** `~/.undreocol/apk-firma.jks` y `apk-firma.clave` en dos lugares; (c) imágenes de `/storage` dentro del APK; (d) revisión externa de `ConfianzaNucleo.java` si se quiere más rigor. |
| 6 | **Camino B** (dominio `undreocol.com` comprado el 2026-12-09, en Cloudflare Registrar): un túnel por acueducto (`<acueducto>.undreocol.com`), sin certificado que instalar y con acceso desde datos móviles. **Hecho y probado:** `scripts/cloudflare/tunel_acueducto.py` (crear/estado/borrar un túnel + su DNS, idempotente, no pisa registros ajenos) y `probar_tunel.sh` (27 comprobaciones contra la cuenta real: túnel, certificado público, HTTP/2, API, limpieza). **Hallazgo:** `cloudflared` debe correr con `--protocol http2` (TCP); el modo por defecto usa UDP y muchas redes lo bloquean. **Hecho (2026-12-09): QR de emparejamiento en modo público** — con `UNDREOCOL_URL_PUBLICA=https://<acueducto>.undreocol.com` el QR va **sin huella**; la app solo acepta UN subdominio de `undreocol.com` (fijo en la app y en el servidor; rechaza sufijos disfrazados, dos niveles, puerto, ruta, usuario, http) y, al pasar de red local a pública, **suelta la CA fijada** (`olvidar()` restaura la confianza del sistema sin reiniciar). Pruebas: 18 del servidor, 9 unitarias (`npm run test:unit`, con 3 mutaciones de seguridad atrapadas), 32 en la JVM y suite N de Playwright (6). **Hecho: IP real del visitante por el túnel** (`ClientIpFromCloudflare`; sin esto, los límites de intentos serían uno solo para todo internet). | 🟡 **Hecho (2026-12-10, sin probar en Windows):** (b) `cloudflared` 2026.12.0 en el instalador (huella fija, dentro del `.exe`), sitio de Caddy solo en 127.0.0.1:8081 para el túnel, servicio de Windows con http2 y token entregado por el técnico (`/TOKENTUNEL=`, `TUNEL.bat`); ver HARNESS §8.9b. **Hecho después (2026-12-10): el token ya no lo pega el técnico:** el servidor de licencias crea el túnel desde el panel (HARNESS §8.9c) y el PC lo recibe al activar/renovar; por el túnel solo pasa la API del lector. **Hecho (2026-12-10):** `CF_API_TOKEN` limitado (la zona y el servidor están en cuentas de Cloudflare distintas: el servidor toma la cuenta de la propia zona), servidor desplegado y **túnel de prueba creado y borrado contra Cloudflare real**; seguridad del acceso por internet (solo la API del lector, GET/POST, 16 MB, cabeceras; 398 pruebas de evasión, nuclei y ZAP sin hallazgos; HARNESS §8.9c-d). **Pendiente:** probar el servicio en un **PC Windows real con un túnel real**; reglas de Cloudflare en la zona (Bot Fight Mode y límite de peticiones para `/api/auth/*`, recomendadas, no automatizadas); **revocar el token de API de las pruebas del 2026-12-09** (en la cuenta de Cloudflare donde está el dominio). |
| 7 | Medidores digitales; eventualmente todo en Cloudflare (Workers + D1, que es SQLite) | ⏳ Futuro |

**Pendiente de decidir — mapa con API (pedido del usuario, 2026-11-30):** hoy el «mapa de la red de agua» de la página pública es una **imagen** que sube el administrador. Se pidió que sea un mapa real (marcado por el administrador, centrado en Limonar, Soacha, Cundinamarca). Opción recomendada: Leaflet + OpenStreetMap (gratis, sin llave), con el administrador marcando puntos y zonas; necesita internet en el navegador de quien lo ve y habría que permitir `tile.openstreetmap.org` en la política de seguridad de Caddy. Sin internet se mostraría la imagen de respaldo.

---

## 3. Qué está hecho (con commits)

| Commit | Qué |
|---|---|
| `a32c4f0` | Marca UndreoCol, recibo editable desde Ajustes, README en español, SQLite y PHP 8.4 por defecto |
| `34c9123` | Logo propio del acueducto en el recibo, íconos, prefijo `REC-` |
| `52097a2` | Mensajes del backend, validación y correo en español |
| `0dea09e` … `8cbd1ef` | Interfaz completa en español, formato `es-CO`, rutas `/admin`, `/lector`, `/sitio` |
| `bbedf1b` | Instalación limpia (solo administrador, sin datos de Indonesia), cajas en COP |
| `0f5d9b1` | Correcciones halladas con prueba real en navegador; scripts de verificación; CI |
| `be430dc` | HARNESS.md y CHANGELOG.md |
| `b6fa08a` | Pagos en oficina (backend): API, medios configurables, anulación, migración |
| `a1bca1b` | Pantalla "Registrar pagos", lector solo de lecturas, ficha del lector con lecturas |
| `cd3faab` | Seguridad: sin contraseñas por defecto, contraseña propia del lector, dependencias sin avisos |
| `91e0fc0`, `5e187c9` | App del lector sin conexión: cola en el celular, sincronización idempotente, conflictos |
| `59e056e` + commit `feat(fotos)` del frontend (2026-11-20) | Foto obligatoria, OCR sin red, "Ver foto" del administrador, ajuste de rodillos |
| `c50db2c` | Foto obligatoria y OCR sin conexión (frontend) |
| `54cf963` | Nombre correcto **UndreoCol** y kit de marca (logo, íconos, colores) |
| `5dd04bd`, `7df9687` | Punto 5: instalador Windows, HTTPS local, copias cifradas, restauración, actualización; auditoría con 4 fallas corregidas |
| `140afd6` | Dos copias diarias (1:00 p. m. y 4:30 p. m.) y README actualizado |
| `f3fc63a`, `dd28584` | Software **propietario**: licencia por suscripción (clave Ed25519) y aviso legal |
| `e6b757e` | Instalador `UndreoCol-Instalador.exe` (NSIS) y página pública |
| `0e58616`, `db6ba85` | Publicación de la página en GitHub Pages (solo `landing/`) |
| `01f24cd`, `05848fc` | Factura V2 (diseño del usuario; 1, 2 o 4 por hoja carta; color por acueducto), gestor de licencias y contacto en la página |
| `f79c822` | `scripts/publicar_version.sh`: publica el instalador en Releases con un comando |
| `a47811f` | Conectar un celular con código QR, guía con «Comprobar» e «Instalar app» |
| `b14624a`, `c97d70d` | `CLAUDE.md` con el cierre de sesión; `publicar_version.sh` seguro ante cortes y con la etiqueta correcta |
| `7b9a4df` | Servidor de licencias en línea con panel del proveedor (`servidor-licencias/`) |
| `5c2d688` | El sistema se activa con correo y contraseña y renueva solo (`LicenseOnlineService`, comandos, rutas) |
| `5abd92e`, `405560f` | Ajustes → Licencia con «Activar este PC», instalador con correo y contraseña, renovación en la copia diaria, `desplegar.sh` y documentación |
| `0ee6e95` | Servidor de licencias publicado en Cloudflare; su dirección queda en `be/config/licencia.php` |
| `7195825`, `7447079` | «¿Olvidó su contraseña?» con la cuenta del acueducto, «Mi contraseña» en el panel, contraseñas de un solo uso; migraciones del servidor en el repositorio |
| `4f7c413`, `a16f150` | Documentación al día con la activación por correo; la copia en la nube (R2) pasa a ser opcional |
| `3dd08ea` | Actualizaciones automáticas firmadas (OTA) y HTTPS de PHP con los certificados de Windows |
| `e601624` | OCR mejorado con 9 fotos reales: Girar/Enderezar, iluminación, ubicación de rodillos, plantillas 0–9, reglas con la lectura anterior; banco `scripts/banco_ocr.mjs` |
| `c3c01dc`, `a341055` | Copia cifrada y comprobada de la llave maestra en USB (`scripts/licencias/respaldar_llave.sh`) |
| `be6d4db`, `f949cca` | Kit del técnico en USB y «Licencia para instalar sin internet» en el panel |
| `c90af13`, `635ad57` | Panel: verificación en dos pasos, salud de cada PC y copia semanal de la base (publicado el 2026-11-24; almacén KV de copias creado) |
| `bd9f2fa` | Publicación liviana: versión con solo la actualización (~26 MB); instalador en la publicación fija «instalador», solo cuando cambia la instalación; paquete recortado |

**Verificación al cierre de `a1bca1b`:** 60 tests de backend ✅ · compilación y lint ✅ · `check_i18n` = 0 ✅ · prueba de humo de 19 pantallas ✅ · prueba de punta a punta del pago en navegador ✅ ($41.000 a la caja Nequi).

---

## 4. Decisiones tomadas (no reabrir sin motivo)

| Decisión | Detalle |
|---|---|
| Una instalación por acueducto | Cada uno con su equipo y su SQLite. No multi-tenant. |
| Tarifa | `consumo (m³) × valor del m³ + cargo fijo`. Cargo fijo = mantenimiento del alcantarillado, $ 5.000. Sin estratos ni subsidios. |
| Recibo | Editable por acueducto (textos, notas, firmante, logo); lo impreso queda congelado. |
| Pagos | Solo en la oficina, por Nequi, Daviplata o transferencia; **sin pagos en línea**. Efectivo opcional por configuración. |
| Quién hace qué | El administrador registra pagos; el lector solo lee medidores. Sin rol de cajero aparte. |
| Cobro | No se cobra sin recibo impreso (o reimpreso tras corregir una lectura). |
| Medidores | Analógicos con lectura por foto/OCR (punto 3); digitales más adelante. |
| Licencia | **Propietaria** de Mateo Castro, por suscripción (2026-11-21; antes MIT). Clave firmada Ed25519 validada sin internet; vencida = solo consulta, datos nunca bloqueados. Aviso MIT de PAMSIMAS en THIRD-PARTY-NOTICES.md. |
| Infraestructura (2026-11-19) | Servidor principal = PC **Windows** de la oficina (tiene internet y Wi‑Fi). Sin costo: los lectores sincronizan por el Wi‑Fi de la oficina. Respaldo "híbrido" = copias cifradas automáticas a USB + Cloudflare R2; **no** dos servidores vivos sincronizados (riesgo de conflictos). |
| Sin señal en campo | En partes del barrio no hay señal: la lectura debe funcionar 100 % sin conexión y sincronizar después sin duplicar ni sobrescribir. |
| Medidor | Rain Meter LXSG‑13D1 (rodillos analógicos); digitales en el futuro. |
| `CLAUDE.md` solo local | Las instrucciones para los chats quedan **solo en el PC del usuario**, fuera de GitHub (`.gitignore`). No subirlo sin que el usuario lo pida (2026-11-24). |

Reglas técnicas detalladas: [HARNESS.md §4](HARNESS.md#4-reglas-del-proyecto).

---

## 5. Pendientes y riesgos conocidos

### 5.1 ✅ Respaldo del código (resuelto el 2026-11-19)
- `origin` = **https://github.com/digita1web/Undreocol** (repositorio propio). La rama `acueducto-colombia` está subida y enlazada (`git push` sin argumentos).
- `upstream` = repositorio original `luminariadev/pamsimas`: solo como referencia. **No subir ahí.**
- El primer CI en GitHub ([ejecución 44650217252](https://github.com/digita1web/Undreocol/actions/runs/44650217252)) pasó en verde.
- Nombre: el sistema se llama **UndreoCol** (decisión del usuario, 2026-11-20; antes se escribía "Undrecol" por error). El repositorio de GitHub se llama `Undreocol`; si se renombra, hay que actualizar `git remote set-url origin ...`.
- Al cerrar cada sesión: `git push` para que lo hecho no quede solo en este equipo.
- **2026-11-28: GitHub «marcó» la cuenta `digita1web`** (señalamiento automático, cuenta nueva que sube `.exe` grandes): para el público todo daba 404 (perfil, repositorio, versiones, página), aunque con sesión iniciada estaba completo. Se activó la verificación en dos pasos (GitHub la exige para escribir al soporte) y se pidió la revisión en <https://support.github.com/contact/reinstatement> («Puedo iniciar sesión, pero mi perfil… no es visible»). **El 2026-11-29 ya estaba restablecida** y se verificó todo (código = local `79f3f83`, `v2026.11.25` con la huella del `.zip`, instalador y página). Mientras dure algo así: instalar con la USB del kit y no publicar versiones (HARNESS T41).
- 2026-11-19: se reescribió la historia de los 14 commits de UndreoCol para quitar la línea `Co-Authored-By` de la herramienta (decisión del usuario); los identificadores de commit cambiaron y este archivo y CHANGELOG.md ya usan los nuevos. **Regla:** los commits no llevan coautores de herramientas.

### 5.2 Técnicos
- 4 avisos moderados de npm solo en herramientas de compilación (`glob`/`minimatch` vía `vite-plugin-pwa`); ver HARNESS §7.
- La base de datos demo (`SEED_DEMO_DATA=true`) conserva contraseñas conocidas a propósito (solo para pruebas; nunca en producción).
- Datos demo (`SEED_DEMO_DATA=true`) y repositorios *mock* del frontend siguen con datos de Indonesia; los usan 11 archivos de test.
- Restos heredados solo para historial: código `qris`, entregas del lector (`/admin/verificar-entregas`, fuera del menú), columna `qris_proof_path`.
- `docs/` sigue en indonesio; `docker-compose.yml` sin adaptar (no se usa Docker).
- Anclas del sitio público en indonesio (`/sitio#peta-air`).
- El frontend no tiene ejecutor de tests unitarios (el OCR se prueba con la e2e en navegador).
- **OCR medido con 9 fotos reales (2026-11-23):** 87 % de rodillos bien leídos (antes 47 %), 5 de 9 lecturas exactas con la lectura anterior y **0 errores sin aviso**. Para seguir mejorando el último rodillo (6↔8 con reflejo): **20–50 fotos más**, en `~/UndreoCol-fotos-ocr` con su línea en `cajas.json` (HARNESS R11), y probar en un celular de gama baja.
- ~~HTTPS en la red local~~ ✅ resuelto en el punto 5 con CA propia de Caddy (probado en Chromium; falta en Android real).
- La primera vez con señal, cada celular descarga ~8,5 MB del motor OCR; conviene hacerlo con el Wi‑Fi de la oficina.

### 5.4 Pendientes del punto 5 (lo que solo puede hacer el usuario)
- **Auditoría del instalador (2026-11-21):** 4 fallas corregidas antes de probar en Windows.
  - La comprobación HTTPS final fallaba siempre en PowerShell 5.1 (T30).
  - Actualizar podía pisar la base con una copia a medias (T32).
  - Errores 502 al reciclar php-cgi: ahora con reintento de Caddy y SQLite en WAL (T31).
  - Cambiar la IP deja atascadas las lecturas sin enviar de los celulares (T33): ahora se advierte y se pide confirmar.

  Las 3 pruebas de Linux pasan con estas correcciones. El Anexo A suma 2 verificaciones nuevas para Windows.
- **Copias diarias a la 1:00 p. m. y a las 4:30 p. m.** (decisión del usuario, 2026-11-21: la oficina cierra entre las 5 y las 6 p. m.).
- **Ejecutar el Anexo A en un PC Windows real** y en 2 celulares Android de gama baja; nada de Windows se ha ejecutado aún (HARNESS §8.5): `php-cgi` por FastCGI, tareas programadas, firewall, USB por etiqueta, `certutil`.
- **Cuenta real de Cloudflare R2** del acueducto (opcional desde 2026-11-22; bucket `undreocol-copias`, token Object Read & Write) y primera copia real; comprobar el repositorio en el bucket. Sin R2: solo USB, más una segunda USB fuera de la oficina.
- **Quién guarda la hoja de claves** (Anexo B del documento): decidirlo y hacerlo antes de usar el sistema con datos reales.
- **Valores por defecto usados sin preguntar:** Windows 10/11 de 64 bits con 4 GB y 5 GB libres; sin cuenta de Cloudflare todavía; reserva de IP en el router (con IP fija de Windows como alternativa); encargado del acueducto guarda las claves; copia diaria a la 1:00 p. m.; 7 diarias y 4 semanales; USB con etiqueta `UNDREOCOL`.
- **Publicar una versión nueva:** `instalacion/construir_instalador.sh ~/UndreoCol-instaladores` y luego `scripts/publicar_version.sh vAAAA.MM.DD` (pide el token de GitHub). La última publicada es la **v2026.11.29-2** (2026-11-29). Para `git push` y para publicar, GitHub pide un **token** (no la contraseña de la cuenta); con la verificación en dos pasos activada desde el 2026-11-28 es obligatorio.
- Prueba de restauración **anual** y al cambiar de PC (guía §5.5).

### 5.5 Pendientes del negocio (los hace el usuario)
- **Cambiar la contraseña del panel** de licencias (la generó el asistente el 2026-11-22): en el panel, botón «Mi contraseña» (cuando esté publicado el servidor actualizado). El token temporal de Cloudflare ya fue borrado (comprobado el 2026-11-22).
- **Copia de la llave maestra en 2 USB** (cifrada, con frase en papel): conectar la USB y ejecutar `scripts/licencias/respaldar_llave.sh` (o en el gestor, «Copia de seguridad de la llave maestra»). Hacer la segunda USB respondiendo «n» a «¿Es la PRIMERA USB?». Guardar las dos USB y el papel en tres lugares separados. ✅ **USB 1 hecha y comprobada el 2026-11-24** (USB «U MATEO», huella `722da993…`). Falta la **USB 2** (misma frase) y guardar USB 1, USB 2 y el papel en tres lugares distintos.
- Registrar el software en la **Dirección Nacional de Derecho de Autor** (gratis, en línea) y preparar el **contrato de suscripción** con un abogado.
- **Formulario de la página:** crear uno gratis en formspree.io y poner su ID en `landing/config.js` (`formspree`).
- **Confirmar el correo** de la página: quedó `pragramademateo@gmail.com`, tal como lo escribió el usuario (¿«programademateo»?).
- **Firma de código (ya no es opcional, 2026-11-27):** en el primer PC Windows real, el *Control Inteligente de Aplicaciones* de Windows 11 bloqueó el instalador sin dejar seguir (HARNESS T40). Opciones investigadas el 2026-11-28 para una persona en Colombia (precios orientativos):
  - **Azure Artifact Signing** (USD 9,99/mes): **no sirve hoy**, solo acepta personas de EE. UU. y Canadá, y empresas de algunos países (no Colombia).
  - **Certum Standard (OV/individual) en la nube SimplySign**: unos USD 99–115/año por revendedores (209 € en la tienda de Certum). Lo más barato; no tiene firma automática documentada (se firma desde el PC con la app del celular). Certum no restringe países.
  - **SSL.com IV + eSigner**: unos USD 129/año + USD 180/año de eSigner (~USD 309). Lo más fácil de automatizar en `publicar_version.sh`.
  - **Sectigo OV/IV**: unos USD 210–226/año con token USB físico.
  - **Certum Open Source** (49 €): **no sirve**, el software es comercial y lo revocan.
  - Firmar no quita al instante el aviso de SmartScreen (la reputación se gana con descargas), pero sí debería dejar pasar el Control Inteligente de Aplicaciones.
  - Recomendación: **Certum Standard individual en la nube** para empezar; si firmar a mano se vuelve pesado, pasar a SSL.com eSigner. Falta decisión del usuario.

### 5.3 Entorno local
- PHP 8.4 estático y Composer en `~/.local/bin` (`export PATH=~/.local/bin:$PATH`).
- `be/.env` local quedó con `APP_LOCALE=es`, `APP_TIMEZONE=America/Bogota` e `INITIAL_ADMIN_PASSWORD=` vacía (genera una aleatoria); sigue con `DB_CONNECTION=mysql`, así que para usar SQLite hay que cambiarlo.
- `fe/.env` local tiene `VITE_REVERB_APP_KEY` con valor: hay que dejarlo vacío (no se usa Reverb).

---

## 6. Datos que faltan del acueducto

Se necesitan para el punto 3 y para el despliegue:

| Dato | Para qué |
|---|---|
| Número de suscriptores | Dimensionar el equipo y las copias de seguridad |
| ~~¿Hay señal en campo?~~ | ✅ Respondido: en algunas partes no hay señal |
| ~~Tipo de medidor~~ | ✅ Rain Meter LXSG‑13D1 (foto recibida) |
| Valor real del m³ de agua | Reemplazar el valor de ejemplo (3.000) en Ajustes |
| NIT, nombre, ciudad, firmante y logo | Configurar el recibo |
| Día de vencimiento y valor del recargo por mora | Ajustes (hoy: día 25 y $ 2.000) |

---

## 7. Cómo retomar (checklist)

```bash
cd ~/UndreoColSotfware/acueducto && git checkout acueducto-colombia && git pull && git status
export PATH=~/.local/bin:$PATH
cd be && php artisan test                 # debe dar 117 pasando
cd ../fe && npm run build && npm run lint
cd .. && python3 scripts/check_i18n.py    # debe dar 0
```

Luego:
1. Leer [CLAUDE.md](CLAUDE.md) y §2 (hoja de ruta); tomar el primer punto pendiente.
2. Seguir [HARNESS.md](HARNESS.md): puertas de calidad antes de cada commit y prueba en navegador si se tocan pantallas.
3. **Al terminar:** seguir [CLAUDE.md](CLAUDE.md), sección «Al terminar cada sesión»: actualizar este archivo (fecha, §2, §3, §5) y [CHANGELOG.md](CHANGELOG.md), hacer commit, armar el instalador si cambió algo de él y dejar al usuario el bloque **«Lo que le toca»** (push y publicación) igual siempre. Cuando el usuario avise, comprobarlo (HARNESS §9).

---

## 8b. «Enviar recibo»: diseño decidido y siguiente paso

- **Decisiones del usuario (2026-11-25):** el recibo se entrega por **WhatsApp y correo**, enviados **desde el celular del lector** (el PC de la oficina no envía correo). Se descartó la impresora térmica Bluetooth por ahora. El suscriptor autoriza el uso de sus datos con **firma en pantalla**.
- **Hecho (fase 1):** `customer_consents` y `customers.contact_phone / contact_email / contact_consent_at`; `POST /api/petugas/consents` (idempotente, firma PNG en disco privado), `DELETE /api/admin/customers/{código}/consent`; cola `consents` en IndexedDB (v3); `ConsentModal`, `SignaturePad`, texto `consentText.ts` (versión `v1`: si se cambia una palabra, subir la versión y agregarla a `CustomerConsent::TEXT_VERSIONS`).
- **Pregunta resuelta:** el celular **ya recibe** `waterRate` y `adminFee` en el tablero (`/petugas/dashboard`), y el servidor calcula `usage × tarifa + cargo fijo` (`MeterReadingService`). Se puede armar el recibo sin señal con la misma fórmula; el valor del servidor manda cuando ya sincronizó.
- **Hecho (fase 2, 2026-11-29):** [ReceiptSharePanel](fe/src/modules/petugas/components/ReceiptSharePanel.tsx) en la tarjeta de contacto; texto en [receiptMessage.ts](fe/src/modules/petugas/data/receiptMessage.ts) (función pura: valor del servidor o, sin señal, consumo × tarifa + cargo fijo + recargo pasado el día límite, igual que `Bill::lateFeeAmount`); `wa.me/57<celular>?text=…` y `mailto:` (los dos con `window.open`); `POST /api/petugas/receipt-shares` ([ReceiptShareService](be/app/Services/ReceiptShareService.php): zona, autorización vigente, destino tomado del servidor y enmascarado, idempotente); cola `shares` en IndexedDB (v4), se envía después de las autorizaciones; tras 5 rechazos del servidor se descarta (el mensaje ya salió). El tablero trae ahora `payment_methods` y `organization_phone`; cada suscriptor trae `lastReceiptShare`.
- **Qué NO hace (a propósito):** no confirma que el suscriptor lo recibió; la constancia dice que el lector **abrió** WhatsApp o el correo con el recibo. No manda nada desde el PC de la oficina.
- **Siguiente:** probar en 2–3 celulares Android reales (que `wa.me` abra la app de WhatsApp desde la app instalada); ver los envíos en el panel del administrador (ficha del suscriptor: autorización, envíos y botón de retirar); después, recibo como imagen/PDF con `navigator.share`.
- **Pendiente del usuario:** que un abogado revise el texto de autorización y la política de datos del acueducto (el sistema es encargado; cada acueducto es el responsable). Ver §5.5.
- Falta ver la ficha de autorización en el panel del administrador (hoy solo hay el endpoint de retiro).

---

## 8. Próximo paso concreto

1. ✅ Servidor de licencias actualizado y versión **v2026.11.22-2** publicada (2026-11-22; huella del instalador `29e7b5dd…f313a53`, verificada en GitHub).
1. ✅ **v2026.11.22-3** publicada y verificada (2026-11-22): R2 opcional y **actualizaciones automáticas** (la primera versión que las trae; los PC instalados antes se actualizan esta vez con el instalador). Huellas: instalador `1e73ffb2…`, paquete de actualización `cb5c26c0…`; el aviso firmado se verificó descargándolo de GitHub con `undreocol:actualizacion --buscar`.
1. ✅ **v2026.11.23** publicada y verificada (2026-11-23; instalador `255b0550…`, paquete de actualización `bfbdfbf4…`; el aviso firmado se verificó desde GitHub). Los PC con la v2026.11.22-3 la ven en *Ajustes → Actualizaciones*: primera prueba real de la actualización automática.
1. ✅ **v2026.11.24** publicada y verificada (2026-11-24; instalador `eb15541f…`, el mismo del kit). ✅ Servidor de licencias publicado el 2026-11-24 con el botón «Licencia para instalar sin internet» (probado en producción con un acueducto temporal, ya borrado). ✅ USB de 16 GB formateada como **UNDREO-KIT**; kit actualizado el 2026-11-24 con el instalador 2026.11.24-bd9f2fa (el publicado). Falta: descargar del panel las licencias de cada acueducto a `licencias/` y probar el kit en un PC Windows real.
1. ✅ **v2026.11.25** publicada y verificada (autorización de datos; paquete `38a18a98…`). ✅ **v2026.11.29** publicada y verificada el 2026-11-29 («Enviar recibo» por WhatsApp y correo; paquete `654a9645…`, código en GitHub = `6b4099c`). ✅ **v2026.11.29-2** publicada y verificada el mismo día (Ayuda corregida; paquete `51d702fd…`, aviso firmado con la versión 2026.11.29-bbc7bcb; código en GitHub = `bbc7bcb`). El instalador de la página sigue siendo el `fec617c3…` (2026.11.24): la instalación base no cambió. ✅ **v2026.12.05** publicada y verificada (paquete `fb64dd98…`, código `8063275`).
1. ✅ **v2026.12.05-2** publicada y verificada el 2026-12-05 (paquete `6a88409c…`; **instalador de la página actualizado** a 2026.12.05-21c5622, `4561dc6c…`; la página muestra «Versión 2026.12.05 · 5 de diciembre de 2026 · 99 MB»; código `21c5622`).
1. 🟡 **Auditoría de calidad con Playwright (2026-12-08/09, sin publicar):** 14 fallas reales corregidas (pagos que se mezclaban en PC lento, fechas UTC en gastos/caja, fechas futuras, informe que no cuadraba, retiro de autorización Ley 1581, límite de intentos compartido, avisos detrás de la ventana, gasto no atómico, textos en indonesio/inglés…). Informe: `docs/AUDITORIA-QA-2026-12-08.md`. Suite `fe/tests-e2e` (62 pruebas, `scripts/qa_playwright.sh`): antes 43/58, después 62/62. Servidor 155 pruebas. Se agregó `@playwright/test` (Apache-2.0) como dependencia de desarrollo; no va en el instalador.
1. ✅ **v2026.12.06-3** publicada y verificada el 2026-12-06 descargando los archivos (paquete `6ca4be58…`, manifiesto `feb3467c…`, instalador de la página `9647566d…`; código `5d83807`; la más reciente; sin instaladores viejos).
1. 🟡 **Actualizaciones robustas (2026-12-06, publicado en la v2026.12.06-3):** el usuario dijo que en su PC solo salía «Buscar ahora». Desde aquí la búsqueda sí encuentra la versión; la causa en su PC no se confirmó (pedir foto de la tarjeta). Se agregó: última publicada visible, error en recuadro rojo, reintento, respaldo de certificado (firma y huella igual se verifican) y descarga fija a la publicación encontrada (HARNESS). Si su PC con la versión vieja no la encuentra, actualizar esta vez con el instalador de la página.
1. ✅ **v2026.12.06-2** publicada y verificada el 2026-12-06 descargando los archivos (paquete `b5a94dc1…`, manifiesto `38af91a1…`, instalador de la página `70379e90…`; código `ae45077`; la más reciente; sin instaladores viejos).
1. 🟡 **Reimprimir recibos (2026-12-06, publicado en la v2026.12.06-2):** el administrador reimprime un recibo ya impreso las veces que quiera, igual a la primera vez; y «Anular impresión» ya no falla por la falta de Idempotency-Key (lo encontró el usuario en su PC real). Probado: `ReceiptWorkflowTest` y `e2e_reimprimir.mjs`.
1. ✅ **v2026.12.06** publicada y verificada el 2026-12-06 (paquete `bafcd2cd…`, manifiesto `a83f0490…`, instalador de la página `de470b81…` con «Publicación: v2026.12.06»; código `37e50dc`; sin instaladores viejos en GitHub).
1. 🟡 **Manzana nueva desde el celular (2026-12-06, publicada en la v2026.12.06):** el lector crea la manzana que no está en su ruta (con barrio) al registrar un suscriptor; se crea en su zona al sincronizar, sin repetidas (HARNESS R15). Lo pidió el usuario probando en su PC real con «MANZANA 21». Probado: 144 pruebas del servidor y las 8 e2e.
1. ✅ **v2026.12.05-4** publicada y verificada el 2026-12-06 (paquete `ba0d601a…`, manifiesto `de7c6a0f…`; **instalador de la página** 2026.12.05-520e3e7, `e50f9ee8…`; código `520e3e7`). Trae Escanear medidor, el semáforo de la cámara y la serie en el detalle. ✅ 2026-12-06: la página muestra «Versión 2026.12.05-4» y los 6 instaladores viejos de noviembre se quitaron (`publicar_version.sh --solo-limpiar`): en GitHub solo queda `instalador/UndreoCol-Instalador.exe`.
1. 🟡 **Medidor y suscriptores nuevos desde el celular (2026-12-06, publicado en la v2026.12.05-4):** «Escanear» en la app del lector (serie escrita por el fontanero; la lectura automática de la serie se descartó, HARNESS R15), registro de suscriptor nuevo con cédula, celular, manzana, lote, autorización y primera lectura; cédula obligatoria y datos del medidor en la oficina. Después (2026-12-05, noche): **cámara con semáforo** rojo/amarillo/verde y foto automática, manzana que se escribe, guía de uso y serie del medidor en el detalle del suscriptor (oficina y lector). Probado: 142 pruebas del servidor, las 8 pruebas e2e en navegador (incluida la nueva `e2e_camara.mjs`), lint y textos. **Falta en un celular real:** ver el semáforo con un medidor de verdad (con https o con la opción de Chrome `unsafely-treat-insecure-origin-as-secure` en la prueba local) y ajustar umbrales si hiciera falta. **Para mejorar la lectura automática:** 30–50 fotos más del recuadro de la serie.
1. 🟡 **Auditoría y carga (2026-12-05, sin publicar):** ver CHANGELOG «Sin publicar» y HARNESS T45, T46. Probado: pruebas del servidor, `e2e_actualizacion.mjs`, `carga_usuarios.mjs` (6 lectores + 3 administradores y 10 lectores con 800 suscriptores: datos cuadrados, 0 errores). **Falta en el PC Windows real:** que «Instalar ahora» arranque la tarea al momento (`schtasks /Run`, el servidor corre como SYSTEM) y que las fotos de lectores y de la junta se vean.
1. 🟡 **PC de 4 GB (2026-12-05, publicado en la v2026.12.05-2):** modo liviano, php-cgi según la memoria, ajustes `-d` de PHP, `GOMEMLIMIT`, caché de rutas/eventos, portada de 195 KB, instalador con cada versión y versión visible en la página (HARNESS R14). Probado: 138 pruebas del servidor, 5 pruebas e2e en navegador, Lighthouse antes/después y `instalacion/pruebas/probar_todo.sh`. **Falta en el PC Windows real:** que `servidor.log` diga «php-cgi: 2 procesos», que haya 2 `php-cgi.exe`, y ver la memoria en el Administrador de tareas antes y después de actualizar.
1. 🟡 **Windows:** el 2026-11-28 se instaló el 2026.11.25 en una máquina virtual VirtualBox con Windows 10 (sin licencia, *solo consulta*); los archivos se pasaron con un CD virtual (`~/vm-transfer/undreocol.iso`) porque la máquina no tiene los complementos de VirtualBox. Al terminar, el navegador abrió `http://10.0.2.15/ca.crt` y **se quedó esperando (ERR_TIMED_OUT)**: falta revisar con `ESTADO` si el servidor arrancó y si `https://10.0.2.15` abre. La USB UNDREO-KIT quedó con el instalador 2026.11.25-d0c03be (también suelto en la raíz); **actualizarla** con `scripts/preparar_kit.sh` (hoy el más nuevo es 2026.11.29-6b4099c).
2. Volver a publicar el servidor cuando cambie `servidor-licencias/` (`servidor-licencias/desplegar.sh`, se puede repetir).
3. Crear en el panel un acueducto de prueba y **probar el instalador en un PC Windows real** con ese correo y esa contraseña, siguiendo el Anexo A de [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md). Los registros están en `C:\UndreoCol\datos\logs`.
4. Repetir con **2 celulares Android**: código QR, certificado, lecturas con foto sin señal y sincronización.

Con eso, los puntos 5, 8b y 8f pasan a ✅. Pruebas en Linux: `instalacion/pruebas/probar_todo.sh` (HARNESS §8.4) y `servidor-licencias/pruebas/probar.sh` (servidor de licencias + sistema).

En paralelo (no bloquea):
- Fotos reales de medidores (10–20) para medir el acierto del OCR (§5.2).
- Cuenta de Cloudflare R2 y la primera copia real.
- Los pendientes del negocio (§5.5).

Limitaciones conocidas (HARNESS R9 y R11): iniciar sesión necesita conexión; la sincronización corre con la app abierta; el OCR solo sugiere.
