# HARNESS — cómo se trabaja y se verifica UndreoCol

Este documento es el **arnés de control** del proyecto: cómo preparar el entorno, qué debe pasar antes de cada commit, las reglas que no se rompen y las trampas ya conocidas. Si un cambio contradice algo de aquí, se actualiza este archivo en el mismo commit.

El historial de cambios está en [CHANGELOG.md](CHANGELOG.md). El estado actual y el siguiente paso están en [CONTINUIDAD.md](CONTINUIDAD.md), que se actualiza al cerrar cada sesión.

---

## 1. Entorno de desarrollo

| Herramienta | Versión | Nota |
|---|---|---|
| PHP | 8.4 con `pdo_sqlite`, `sqlite3`, `gd`, `mbstring` | `composer.json` exige `^8.4` |
| Composer | 2.x | |
| Node.js | 22 | Vite 8; el script de humo usa el `WebSocket` nativo de Node 22 |
| Base de datos | SQLite | Una base por instalación (un acueducto = una instalación) |

**Sin sudo (Linux):** se puede usar el binario estático de PHP de [static-php-cli](https://static-php.dev) (licencia MIT):

```bash
# PHP 8.4 y Composer en ~/.local/bin
export PATH=~/.local/bin:$PATH
php -v && composer -V
```

Primer arranque:

```bash
cd be && cp .env.example .env && php artisan key:generate
touch database/database.sqlite && php artisan migrate --seed
cd ../fe && cp .env.example .env && npm ci
```

> `fe/.env`: `VITE_USE_MOCK_API=false`. Si `VITE_REVERB_APP_KEY` tiene valor, el frontend intenta conectarse a Reverb; como no lo usamos, déjelo **vacío**.

---

## 2. Puertas de calidad (antes de cada commit)

Las cuatro deben pasar. El CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) ejecuta las tres primeras.

| # | Comando | Qué garantiza |
|---|---|---|
| 1 | `cd be && php artisan test` | Backend: 185 tests (SQLite en memoria) |
| 2 | `cd fe && npm run build && npm run lint` | Tipos TypeScript + bundle; el lint no debe sumar avisos nuevos |
| 3 | `python3 scripts/check_i18n.py` | Ningún texto visible en indonesio (sale con 1 si encuentra) |
| 4 | Prueba de humo en navegador (sección 3) | La app real carga, inicia sesión y no muestra errores ni indonesio |

La puerta 4 es obligatoria cuando el cambio toca pantallas. **Revise las capturas**: el resultado en texto solo no basta (ver trampa T6).

---

## 3. Prueba de humo en navegador

Se usa [scripts/smoke_ui.mjs](scripts/smoke_ui.mjs), sin dependencias: Node 22 más un Chromium headless.

```bash
# 1. Base limpia con el seeder de instalación real
DB=/tmp/undreocol-smoke.sqlite; rm -f $DB; touch $DB
cd be
DB_CONNECTION=sqlite DB_DATABASE=$DB INITIAL_ADMIN_PASSWORD=Prueba-2026 php artisan migrate --seed --force

# 2. Backend: desde be/public y con php -S (NO "artisan serve", ver trampa T1)
cd public && DB_CONNECTION=sqlite DB_DATABASE=$DB BROADCAST_CONNECTION=log LICENCIA_EXIGIR=false \
  php -S 127.0.0.1:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php

# 3. Frontend (otra terminal)
cd fe && VITE_REVERB_APP_KEY= npx vite --host 127.0.0.1 --port 5173

# 4. Recorrido (otra terminal)
CHROME_BIN=/ruta/a/chrome-headless-shell SMOKE_USER=admin SMOKE_PASS=Prueba-2026 \
  node scripts/smoke_ui.mjs /tmp/capturas /admin/inicio /admin/ajustes /admin/suscriptores \
  /admin/lectores /admin/recibos /admin/verificar-entregas /admin/caja /admin/gastos \
  /admin/reportes /admin/transparencia-por-zona /admin/perfil-acueducto /admin/mapa-publico \
  /admin/mi-cuenta /admin/ayuda /sitio
```

Para el módulo del lector hay que crear antes una zona, un lector y un suscriptor, desde el panel o por la API, y repetir el paso 4 con `SMOKE_USER=<usuario del lector>` y `SMOKE_PASS=<su celular>` en las rutas `/lector/...`.

**Prueba de punta a punta del pago en oficina** ([scripts/e2e_pago_oficina.mjs](scripts/e2e_pago_oficina.mjs)). Sobre una base **limpia** con los servidores de los pasos 2 y 3, crea por la API la zona, el lector, el suscriptor, la lectura y la impresión del recibo. Luego registra el pago **en la interfaz** (buscar → Registrar pago → Nequi → comprobante) y verifica que la factura quedó pagada y que el valor entró a la caja Nequi:

```bash
ADMIN_PASS=Prueba-2026 node scripts/e2e_pago_oficina.mjs /tmp/capturas   # sale con 1 si algo falla
```

**Prueba de la autorización de datos** ([scripts/e2e_autorizacion.mjs](scripts/e2e_autorizacion.mjs)). Mismo montaje que la prueba sin conexión (versión compilada con `vite preview` y base limpia). Con la red cortada, el lector pide la autorización, dibuja la firma con el ratón y comprueba que quede en la cola con su firma; al volver la red se envía sola. Verifica que un celular inválido y la falta de firma no guarden nada, la autorización «de palabra» con testigo y el retiro por el administrador:

```bash
ADMIN_PASS=Prueba-2026 node scripts/e2e_autorizacion.mjs /tmp/capturas   # sale con 1 si algo falla
```

**Prueba de «Actualizaciones»** ([scripts/e2e_actualizacion.mjs](scripts/e2e_actualizacion.mjs)). Monta su propio servidor de actualizaciones (pedazos HTTP Range, lento a propósito) con un paquete firmado por una **llave de prueba fija** (nunca la maestra; `node scripts/e2e_actualizacion.mjs --llave` la imprime). El backend debe arrancar con `UNDREOCOL_ACTUALIZACIONES=http://127.0.0.1:8765 LICENCIA_CLAVE_PRUEBA=<llave>` (la llave extra se ignora con `APP_ENV=production`) y la prueba necesita `E2E_DB=<base>` para hacer de «tarea de Windows» con artisan. Verifica barra de avance, descarga por pedazos, «Descargada y verificada», confirmación dentro de la tarjeta (ninguna ventana del navegador), que la tarea use el archivo ya descargado y el «¡Listo!» final.

**Prueba de «Escanear medidor»** ([scripts/e2e_escanear.mjs](scripts/e2e_escanear.mjs)). Mismo montaje. Serie existente → abre su lectura; serie con un dígito distinto → pregunta por la parecida; serie nueva → asignar a un suscriptor existente (queda en el servidor); registrar suscriptor nuevo con foto, primera lectura y autorización de palabra (dirección «Manzana 4, Lote 7, Barrio El Prado»); cédula repetida rechazada con el dueño y nada en la cola; y **sin red** el registro queda en el celular y se envía solo.

**Prueba del semáforo de la cámara** ([scripts/e2e_camara.mjs](scripts/e2e_camara.mjs)). Mismo montaje; necesita `python3` con Pillow. Arma videos Y4M con la foto de `scripts/fixtures` y se los da a Chrome como cámara (`--use-file-for-fake-video-capture`): bien encuadrada → verde y foto sola; oscura → rojo «Muy oscuro»; lejos → rojo «Acérquese»; mancha de reflejo → amarillo; foto automática apagada → verde esperando el botón; y que el círculo quepa en una pantalla de 412 px.

**Actualizaciones robustas (2026-12-06, el usuario no veía «Instalar» en su PC):** `UpdateService::check` lee la redirección de `…/releases/latest/download/UndreoCol-Actualizacion.json` (sin seguirla) y guarda `base` = carpeta de la publicación exacta (`…/releases/download/vX`); el paquete se baja de ahí (`urlPaquete`). `pedir()` reintenta una vez ante corte de conexión y, ante error de certificado (cURL 60/77/35), repite con `verify => false`: seguro solo aquí porque el manifiesto va firmado (Ed25519) y el zip se compara con la huella firmada. El estado trae `ultima` (última publicada aunque no sea más nueva) y la tarjeta muestra instalada y última, «Tiene la versión más reciente» o un recuadro rojo con el motivo. Probado en `UpdateTest` (17) y contra GitHub real con `undreocol:actualizacion --buscar`.

**Prueba de reimpresión** ([scripts/e2e_reimprimir.mjs](scripts/e2e_reimprimir.mjs)). Mismo montaje. Un recibo ya impreso se marca en *Imprimir recibos* y se imprime dos veces más desde la pantalla (lote nuevo con PDF cada vez, el recibo no cambia: misma instantánea y misma fecha de impresión), y «Anular impresión» funciona. Reimprimir es decisión del usuario (2026-12-06): `ReceiptBatchService::createBatch` acepta recibos `printed`, les conserva `template_snapshot` y `printed_at`, los pasa al lote nuevo y anota `receipt.reprinted`. Los anulados siguen sin poder imprimirse.

**Todas las pruebas de navegador de una vez:** `scripts/e2e_todas.sh` (cada una con base limpia; `PREVIEW_BASE` apunta a la versión compilada). Vive en el repositorio: la carpeta temporal de las sesiones se borra sola.

**Suite de auditoría Playwright** (`fe/tests-e2e/`, 80 pruebas, informes en [docs/AUDITORIA-QA-2026-12-08.md](docs/AUDITORIA-QA-2026-12-08.md) y [docs/AUDITORIA-QA-2026-12-09.md](docs/AUDITORIA-QA-2026-12-09.md); la suite M levanta un Caddy real y prueba la conexión del celular con la app. El código nativo del APK se prueba aparte: `movil/pruebas/probar_confianza.sh`). `scripts/qa_playwright.sh` monta todo desde cero: compila como el instalador (`VITE_REVERB_APP_KEY=` vacío; `fe/.env` trae una clave que NO se usa), base limpia, backend con `LICENCIA_SERVIDOR=` (nunca tocar el servidor de licencias real desde una prueba) y corre las suites A–L. `--licencia` corre la H: firma con una llave de PRUEBA (semilla fija `0x07`×32, pública `6kpsY…`, la de `e2e_actualizacion.mjs`) una licencia vencida y otra vigente con `UNDREOCOL_LLAVE_PRIVADA=<archivo> php scripts/licencias/licencia.php emitir`, prepara datos con la licencia aún no exigida (`tests-e2e/montaje/preparar-licencia.mjs`), instala la vencida con `undreocol:licencia` y arranca con `LICENCIA_EXIGIR=true`. Trampas de la suite: el ingreso está limitado (la ayuda `Api.pedir` espera el `Retry-After` ante 429); las rutas del suscriptor usan su CÓDIGO (`getRouteKeyName`); los conflictos de lectura solo nacen por `/petugas/meter-readings/sync`; `/admin/receipts` viene de a 100; con `page.clock.setFixedTime` la sesión guardada se ve vencida (hay que entrar de nuevo); `page.clock.install` congela los temporizadores y la app no carga. La suite L reproduce cada hallazgo: si una prueba L falla, el defecto volvió.

**Límites de intentos con nombre** (2026-12-09): `throttle:N,M` de Laravel usa UN contador por IP para todas las rutas, y 5 ingresos fallidos bloqueaban «¿Olvidó su contraseña?». Ahora `AppServiceProvider` define `ingreso` (10/min por usuario+IP y 30/min por IP), `recuperar` (5 cada 15 min), `cuenta`, `licencia` y `actualizaciones`. No volver a `throttle:N,M` en rutas sin sesión.

**Fechas:** nunca `new Date().toISOString().slice(0, 10)` en pantallas (es UTC: desde las 7 p. m. es mañana). Usar `todayInColombia()` de `utils/locale.ts`. El servidor rechaza gastos y movimientos de caja con fecha futura (`before_or_equal:today`, con `app.timezone` = Bogotá).

**Informe mensual:** filas y totales salen de los MISMOS `cash_transactions` registrados (ingresos+ajustes / gastos). Un gasto anulado = gasto + reversión. No volver a sacar filas de `expenses` y totales de la caja.

**Prueba de carga** ([scripts/carga_usuarios.mjs](scripts/carga_usuarios.mjs)). Backend con `PHP_CLI_SERVER_WORKERS=2` (como el PC de 4 GB) y `DB_JOURNAL_MODE=wal` sobre base limpia: `ADMIN_PASS=Prueba-2026 E2E_DB=<base> node scripts/carga_usuarios.mjs` (o `LECTORES=10 SUSCRIPTORES=80` para un acueducto grande). Lectores y administradores trabajando a la vez, reenvíos, conflictos, fotos, autorizaciones, recibos, impresión y 2 cajeros cobrando; cuadra los datos en la base y da tiempos p50/p95 por acción. Este PHP de Linux no trae OPcache: los tiempos son más lentos que en Windows.

**Prueba de «Enviar recibo»** ([scripts/e2e_recibo.mjs](scripts/e2e_recibo.mjs)). Mismo montaje. Reemplaza `window.open` para ver qué se abriría sin abrir WhatsApp. Verifica el texto del recibo (lecturas, valor del servidor con su recargo, fecha límite, medios de pago), la dirección `wa.me` con el celular y la negrilla, el `mailto:` con asunto y sin marcas, la constancia en el servidor, que reenviar pida un segundo toque, que sin lectura no ofrezca enviar y, **sin red** con la lectura aún en el celular, el valor calculado en campo y la constancia en la cola que se envía sola al volver la red:

```bash
ADMIN_PASS=Prueba-2026 node scripts/e2e_recibo.mjs /tmp/capturas   # sale con 1 si algo falla (puerto CDP 9337)
```

**Prueba de zonas del lector** ([scripts/e2e_zonas_lector.mjs](scripts/e2e_zonas_lector.mjs)). Mismo montaje, base **limpia**. Verifica que «Agregar lector» no muestre zonas de ejemplo ni texto indonesio, que «Crear zona nueva» venga con el sector Limonar y Soacha, Cundinamarca, que la zona escrita quede asignada y que el lector se guarde:

```bash
ADMIN_PASS=Prueba-2026 node scripts/e2e_zonas_lector.mjs /tmp/capturas   # sale con 1 si algo falla (puerto CDP 9338)
```

**Prueba sin conexión** ([scripts/e2e_sin_conexion.mjs](scripts/e2e_sin_conexion.mjs)). Necesita la versión **compilada**, porque el service worker no existe en modo desarrollo. En lugar del paso 3:

```bash
cd fe && npm run build && npx vite preview --host 127.0.0.1 --port 4173   # el proxy /api sigue apuntando a :8000
ADMIN_PASS=Prueba-2026 node scripts/e2e_sin_conexion.mjs /tmp/capturas
```

El escenario: el lector entra con señal (la ruta y el motor OCR quedan guardados en el celular), se corta la red (DevTools), se recarga la app y registra 3 lecturas, **cada una con foto**. Otro dispositivo lee al tercer suscriptor y luego vuelve la red. Se verifica:
- que las lecturas queden creadas una sola vez y que haya 1 conflicto sin sobrescribir, visible para el administrador;
- que sin foto **no** se pueda guardar;
- que el OCR, **sin red**, lea la foto de muestra ([scripts/fixtures/medidor_rain_lxsg13d1.jpg](scripts/fixtures/medidor_rain_lxsg13d1.jpg)) y sugiera 0 m³ con el rodillo dudoso marcado, y que la sugerencia aceptada quede en `ocr_value`;
- que las fotos suban después de sincronizar y que el administrador pueda abrirlas (lecturas y conflicto);
- que no haya errores de consola.

El recuadro se mueve y se redimensiona con arrastres reales del ratón (CDP `Input.dispatchMouseEvent`), y la foto se carga con `DOM.setFileInputFiles`. Con `E2E_DEBUG=1`, si algo falla, el resultado incluye la cola y las fotos del celular. Antes de repetir la prueba: base limpia y `php artisan cache:clear` (trampa T15).

El script **sale con código 1 si el login falla**. Por cada página devuelve la ruta final, las líneas sospechosas y los errores de consola.

---

## 4. Reglas del proyecto

### R1. Un acueducto = una instalación
Nada específico de un acueducto va en el código: nombre, NIT, ciudad, logo, tarifa, firmante, notas del recibo, mapa, perfil público. Todo se configura en **Ajustes** o en **Perfil público**. Los valores por defecto son genéricos.

### R2. Códigos internos ≠ textos visibles
Los códigos heredados de PAMSIMAS forman parte del contrato API/BD y **no se renombran**: `lunas`, `menunggak`, `tunai`, `aktif`, `'Sudah Dicatat'`, `'Menunggu Verifikasi'`, `dusun/rw/rt`, rol `petugas`, etc. Se traducen **solo al mostrarse**:
- `statusLabel(codigo)` en [fe/src/utils/locale.ts](fe/src/utils/locale.ts). `Badge` ya lo usa.
- En `<option>`: `<option value="Aktif">Activo</option>`, con el valor como código y la etiqueta en español.
- Nunca se compara contra un texto traducido.

### R3. Formato regional en un solo lugar
Moneda, fechas, meses y WhatsApp salen de `fe/src/utils/locale.ts`: `formatMoney`, `formatDate*`, `formatMonthYear`, `MONTH_NAMES_ES`, `toWhatsappNumber` (+57). Prohibido `Intl` con otro locale, `Rp`, `IDR` o `Asia/Jakarta`. Zona horaria: `America/Bogota`.

### R4. Lo impreso no cambia
- **Plantillas de factura:** V1 (3 por hoja A4, `receipts/batch-pdf.blade.php`, solo para lotes viejos) y **V2** (1, 2 o 4 por hoja **carta**, `receipts/factura-pdf.blade.php` + `_factura.blade.php`, diseño entregado por el usuario el 2026-11-21). Cada lote guarda `slots_per_page`; `ReceiptPdfService` usa la V1 para los lotes viejos de 3 y la V2 para los nuevos (prueba: `test_old_three_per_page_batches_are_regenerated_with_their_original_template`). La vista previa del navegador (`ReceiptBulkPage`) repite la estructura de la V2.
- **Tamaños:** `per_page` en el formato del recibo: **1** (grande, `.grande`), **2** (normal) o **4** (compactas en cuadrícula 2×2, `.compacta`, ≈ 10 × 13 cm cada una). Se guarda en cada lote (`slots_per_page`), así que volver a generar el PDF respeta el tamaño con que se imprimió. La vista previa usa `zoom` (1,3 o 0,8) sobre el mismo diseño.
- **Color de la factura** (`accent_color`): lo elige cada acueducto. Debe tener contraste ≥ 4,5 sobre blanco (`ReceiptLayout::contrastOnWhite`, la misma fórmula en el frontend), así se lee impreso y en blanco y negro; si no, se rechaza al guardar y al imprimir se usa `#007A55`.
Cada recibo impreso guarda una foto (`template_snapshot`) de los datos, el formato (`layout`), el firmante y la ruta del logo. Cambiar Ajustes no altera recibos ya impresos. Los logos se guardan con nombre por hash y nunca se borran.

### R5. Seguridad de archivos
`logo_path` solo lo asigna el servidor. Rutas fuera de `branding/` o con `..` caen al logo genérico. Logos: solo PNG/JPG (sin SVG), máximo 1 MB.

### R6. Base de datos
- Las migraciones ya creadas **no se editan**: se agrega una nueva, reversible, que solo toca datos que conservan los valores heredados.
- Los seeders son idempotentes y **no sobrescriben** lo configurado (`firstOrCreate`).
- Al modelo `Setting` (cast `array`) se le pasan valores PHP, **nunca** `json_encode()` (ver trampa T3).

### R7. Pagos en oficina
- El suscriptor paga **en la oficina**; el administrador registra el pago en *Facturación → Registrar pagos*. El lector **no recibe dinero**: solo registra lecturas.
- Medios configurables en Ajustes (`payment_methods`): Nequi, Daviplata y transferencia activos por defecto; efectivo (`tunai`) disponible pero desactivado. Siempre debe quedar al menos uno activo.
- Los medios digitales exigen un número de comprobante **único por medio**.
- El pago queda firme al registrarlo: la factura queda pagada y el valor entra como ingreso a la caja del medio (una caja por medio). El recargo por mora se calcula con la **fecha en que se recibió el dinero**, que no puede ser futura.
- No se cobra una factura cuyo recibo no está impreso, o que debe reimprimirse tras corregir una lectura.
- Un error se corrige **anulando** el pago con un motivo: el ingreso queda como `voided` en el historial, la factura se reabre y el comprobante se libera. Nunca se borra un pago.
- Los soportes de pago se guardan en el disco **privado** y solo los descarga el administrador.
- Catálogo de medios: [be/app/Support/PaymentMethods.php](be/app/Support/PaymentMethods.php). Las entregas de dinero del lector (`officer_deposits`) son historial heredado: no se crean nuevas.

### R8. Contraseñas y acceso
- **No hay contraseñas por defecto.** El administrador inicial usa `INITIAL_ADMIN_PASSWORD` (si es vacía, débil o `password`, la instalación genera una aleatoria y la muestra **una sola vez** en la consola). Volver a ejecutar el seeder **no** cambia la contraseña de un administrador existente.
- **Lectores:** al crearlos se genera una contraseña temporal que el administrador ve una sola vez; el celular **no** es la contraseña. *Restablecer contraseña* genera otra y cierra sus sesiones.
- Toda contraseña temporal obliga a cambiarla al primer ingreso (`users.must_change_password`): mientras tanto la API responde **423** `PASSWORD_CHANGE_REQUIRED` (no 403, que el frontend usa para "rol equivocado") y la app muestra solo la pantalla de cambio.
- Política ([be/app/Support/PasswordPolicy.php](be/app/Support/PasswordPolicy.php)): 8+ caracteres con letras y números, distinta del usuario, del celular y de contraseñas conocidas. Cambiar la contraseña cierra las demás sesiones.
- Dependencias: `composer audit` debe dar 0. `npm audit --omit=dev` (lo que llega al navegador) debe dar 0. **Nunca** usar `npm audit fix --omit=dev`: borra las herramientas de compilación de `node_modules` (trampa T9).

### R9. Lectura sin conexión
- **Toda lectura se guarda primero en el celular** (IndexedDB, [fe/src/app/offline/](fe/src/app/offline/)) y después se envía. Si no hay señal, queda en la cola.
- Cada lectura lleva un **UUID generado en el celular** (`meter_readings.client_uuid`, único). Reenviar es siempre seguro: el servidor responde `duplicate` y no crea nada.
- Un elemento sale de la cola **solo** con respuesta `created`/`duplicate`. Si falla la red, la sesión vence o la contraseña debe cambiarse, todo queda en la cola. Cerrar sesión **no** borra la cola.
- **Conflicto** (ya hay lectura del suscriptor ese mes): nunca se sobrescribe. Se guarda en `meter_reading_conflicts` y el administrador decide en *Facturación → Conflictos de lecturas*.
- Toda la lógica de registro está en [MeterReadingService](be/app/Services/MeterReadingService.php), compartida por el registro con señal y la sincronización (`POST /api/petugas/meter-readings/sync`).
- La hora de la lectura se convierte siempre a `America/Bogota`: el celular envía UTC (trampa T12).
- Sesión del lector: 12 h sin actividad (servidor y celular); administrador: 60 min.
- La sincronización corre **con la app abierta**: al abrirla, al volver la conexión y cada minuto. No se usa Background Sync, que iPhone no soporta.
- Una lectura no se puede corregir si su factura ya está pagada: primero se anula el pago.

### R11. Foto del medidor y OCR
- **La foto es obligatoria** para guardar una lectura. Se toma con la cámara nativa (`<input type="file" capture="environment">`, que funciona sin HTTPS) y se comprime en el celular: lado mayor 1600 px, JPEG 0,72 (~60–300 KB).
- La foto se guarda en IndexedDB (almacén `photos`) **antes** que la lectura, con el mismo UUID. Sube en un paso aparte, después de que el servidor confirma la lectura (o la guarda como conflicto). Si el servidor responde 404, la foto se queda para el siguiente intento. El servidor **nunca reemplaza** una foto ya guardada.
- Las fotos van al disco **privado** (`storage/app/private/meter-photos/AAAA/MM/<uuid>.jpg`). Solo el administrador las ve: "Ver foto" en *Conflictos de lecturas* y en la ficha del lector.
- **OCR solo como ayuda:** Tesseract.js (Apache‑2.0) corre en el celular. Sus archivos (~8,5 MB en `/ocr/`, copiados por `fe/scripts/copy-ocr-assets.mjs`) se descargan la primera vez que hay señal y el service worker los guarda (`undreocol-ocr-v1`). **No** van en el precache, para no inflar la instalación.
- Método ([fe/src/app/ocr/](fe/src/app/ocr/)), revisado el 2026-11-23 con **fotos reales de campo**:
  1. **Girar ⟳ y Enderezar (±45°)** en la pantalla de la foto: el medidor está en un hueco y sale de lado, al revés o inclinado (5 de 9 fotos reales). La foto que se guarda es la original; el giro solo se usa para leer ([rotate.ts](fe/src/app/ocr/rotate.ts)).
  2. El lector encierra **solo los rodillos negros**; el recuadro no tiene que ser exacto: se recorta con margen, se **compensa la iluminación** (`normalizeBackground`: sombra del hueco, reflejo del vidrio, borde oscuro del rodillo), los píxeles rojos se descartan y se **ubica cada rodillo** (`findDrumCenters`; si no se puede, partes iguales). N = Ajustes → *Medidor* (3–8; Rain Meter LXSG‑13D1 = 5).
  3. Cada rodillo se lee **dos veces**: Tesseract (gris compensado y 3 umbrales) y **comparación de formas** con plantillas 0–9 ([digitTemplates.ts](fe/src/app/ocr/digitTemplates.ts), generadas con `node scripts/generar_plantillas_ocr.mjs`). `combineReadings`: si coinciden, confiable; si no, **dudoso**.
  4. `suggestReading`: con lectura anterior, un rodillo de la izquierda dudoso **o imposible** (en un mes sube a lo sumo uno) se toma de la anterior, marcado; una lectura **menor** que la anterior marca los últimos rodillos. Regla de oro: **nunca** una sugerencia equivocada sin aviso de duda.
- **Banco de fotos reales:** `node scripts/banco_ocr.mjs ~/UndreoCol-fotos-ocr` (con `npx vite --port 5173` en `fe/`) corre el código del celular en Chromium sobre cada foto y la compara con la lectura correcta. Las fotos y su `cajas.json` (giro, recuadro y lectura correcta) viven **fuera del repositorio** (es público). Para sumar fotos: copiarlas allí y agregar su línea en `cajas.json`. Reglas: `node --experimental-strip-types --test scripts/pruebas_reglas_ocr.mjs` (8 pruebas).
  - Resultado con 9 fotos reales (2026-11-23), con giro y recuadro bien puestos: antes **47 %** de rodillos y 2–3 de 9 lecturas exactas; ahora **87 %** de rodillos y **5 de 9** exactas con la lectura anterior. **0** sugerencias equivocadas sin aviso. Lo que falla: el último rodillo con reflejo (6↔8) o con la sombra del marco (9), siempre marcado como dudoso.
- **El lector siempre confirma**: la sugerencia solo llena el campo con "Usar X m³". Se guardan `ocr_value` y `ocr_confidence` para medir la precisión real.

### R13. Datos de contacto y autorización (Ley 1581)
- **Sin autorización no hay celular ni correo.** `customers.contact_phone`, `contact_email` y `contact_consent_at` no están en `$fillable`: solo los escribe [ConsentService](be/app/Services/ConsentService.php) al registrar una autorización. Ningún formulario los cambia.
- La autorización la toma el lector (`POST /api/petugas/consents`): firma PNG en pantalla o «de palabra» con nombre del testigo. Un solo envío lleva datos y firma. Idempotente por `client_uuid`: 201 la primera vez, 200 si ya estaba. Sigue la regla R9: sale de la cola solo con `created`/`duplicate`; un error la deja en la cola con el mensaje.
- La firma va al disco **privado** (`consents/AAAA/MM/<uuid>.png`). Cada autorización guarda `text_version`; el texto vive en [consentText.ts](fe/src/modules/petugas/data/consentText.ts) y **cualquier cambio sube la versión** (y se agrega a `CustomerConsent::TEXT_VERSIONS`).
- **Retirar** (`DELETE /api/admin/customers/{código}/consent`) borra celular y correo del suscriptor **y** de la prueba; conserva la firma, la fecha y quién la retiró. Queda en el registro de actividad.
- Celular colombiano: 10 dígitos que empiezan por 3 (`ConsentService::normalizePhone` en el servidor y `normalizeColombianPhone` en `locale.ts`); se guarda sin +57.
- El mensaje de recibo solo lleva lo necesario (nombre, código, lecturas, valor, fechas, medios de pago): nunca la cédula ni la dirección.
- **Envío del recibo** (`POST /api/petugas/receipt-shares`): solo con autorización vigente y el dato del canal; el destino se toma del **servidor** (no del celular) y se guarda **enmascarado**. El valor del servidor manda; el del celular solo se guarda si la factura aún no existe. Si se cambia la fórmula del valor o del recargo en el servidor (`MeterReadingService`, `Bill::lateFeeAmount`), cambiar también `buildReceipt` en [receiptMessage.ts](fe/src/modules/petugas/data/receiptMessage.ts) y correr `e2e_recibo.mjs`.

### R14. Rendimiento en PC de 4 GB (producción)
- **Modo liviano** ([app/modoLiviano.ts](fe/src/app/modoLiviano.ts) + `html.modo-liviano` en `index.css`): con `navigator.deviceMemory` ≤ 4, ≤ 2 núcleos o «reducir movimiento» se apagan animaciones, transiciones y `backdrop-filter`. Las animaciones quedan con **duración 0** (no `animation: none`) para que nada se quede invisible a medio entrar. Forzar para probar: `localStorage['undreocol.modoLiviano'] = '1'` o `'0'`. Una animación nueva con `filter: blur`, `letter-spacing` o `background-position` es lenta en un PC viejo aunque aquí se vea bien.
- **Medir** con Lighthouse (Google, gratis) contra la versión compilada y la sesión iniciada: `npx -y lighthouse@12 URL --port=<CDP> --disable-storage-reset --preset=desktop --throttling.cpuSlowdownMultiplier=4`. Mirar sobre todo **TBT** (bloqueo) y `non-composited-animations`. Medido el 2026-12-05 (CPU 4×): `/sitio` 6,1 s → 0,4 s de bloqueo con modo liviano; panel del administrador 0,55 s → 0,34–0,51 s.
- **Servidor:** ver «Memoria» en §7 (php-cgi según la memoria, ajustes `-d` en `servidor.ps1`, `GOMEMLIMIT`, caché de rutas y eventos).
- **Imágenes:** nada de fotos de varios MB en `fe/src/assets` (la portada pasó de 3 MB y 2808 px a 195 KB y 1600 px: el navegador las descomprime enteras en memoria).
- **Actualizar la app:** `registerType: 'prompt'` + [app/pwa/actualizarApp.ts](fe/src/app/pwa/actualizarApp.ts): busca versión nueva al abrir, al volver a la pestaña y cada 30 min, y muestra «Hay una versión nueva · Actualizar». No recarga sola (no se pierde lo que se está escribiendo).

### R15. Medidor, serie y cédula
- `customers.document_number` (cédula, solo dígitos, única), `lote`, `meter_serial` (solo dígitos, única), `meter_manufactured_on` y `client_uuid` (registro de campo idempotente). Normalización: [CustomerIdentity](be/app/Support/CustomerIdentity.php). La cédula es **obligatoria al crear** (oficina y campo); los suscriptores viejos se editan sin ella.
- La cédula **no** va en `FieldCustomerPresenter` (celular del lector), ni en la página pública (`PublicPrivacyTest`), ni en el recibo. El lector recibe `meterSerial` y `lote`.
- Campo: `POST /api/petugas/customers` ([FieldRegistrationService](be/app/Services/FieldRegistrationService.php)): suscriptor + autorización en **una transacción** (sin firma no queda suscriptor a medias) y la primera lectura (anterior 0) después. `POST /api/petugas/meters/assign`: asignar o reemplazar (pide `replace`). Ambos solo en las manzanas del lector. Cola `registrations` y `assignments` (IndexedDB v5).
- Oficina: celular/correo solo con `office_consent` (constancia `customer_consents.method = 'oficina'`); sin marcarla, 422 con mensaje. El formulario solo envía contacto cuando se marca, para no pedir autorizar otra vez al editar.
- **Manzana nueva desde campo** (decisión del usuario, 2026-12-06): `POST /petugas/customers` acepta `new_manzana` + `new_barrio` (+ `new_zona_id` si el lector tiene varias zonas) en vez de `rt_id`. Se crea dentro de la transacción del registro, en una zona (`rw`) donde el lector ya tiene manzanas, y se le asigna (`syncWithoutDetaching`). Se reutiliza la que tenga la misma clave (`FieldRegistrationService::claveManzana`: «Manzana 21» = «mz 21» = «21») en esa zona; si es de otro lector, 422 con su nombre. Registro `region.created_field`. El perfil del lector trae `rw_id` en `regions` para elegir zona. Probado en `MeterRegistrationTest` y en `e2e_escanear.mjs` (pasos 6 y 7).
- **Cámara** ([CameraCapture](fe/src/modules/petugas/components/CameraCapture.tsx)): visor en un *portal* a `document.body` (dentro de un panel animado, `fixed` no ocupa la pantalla) y la cámara se conecta al `<video>` en un efecto cuando el visor ya existe. Sin contexto seguro (http) o sin permiso → `<input capture>` (cámara normal, sin semáforo). La guía se dibuja con las medidas reales de la pantalla (`geometriaGuia`); el semáforo recorta exactamente esa zona del video deshaciendo el `object-fit: cover`.
- **Semáforo** ([encuadre.ts](fe/src/app/camera/encuadre.ts)): cada 250 ms, recorte de 96×96 del círculo: luz media, proporción de blanco de la esfera (encuadre/distancia), puntos saturados, varianza del laplaciano (nitidez) y diferencia con el cuadro anterior (movimiento). Umbrales calibrados con fotos reales (nítida >1600, borrosa <430; lejos: blanco 0,15–0,28). **Trampa:** una esfera blanca al sol sale con 30 % de puntos saturados y es una foto buena (la de `scripts/fixtures`): por eso el reflejo solo cuenta con luz media < 185 y es amarillo, nunca rojo. Foto sola tras 4 cuadros verdes seguidos (~1 s); preferencia en `localStorage` `undreocol.camara.auto`.
- **OCR de la serie: probado y descartado por ahora (2026-12-05).** Con 6 fotos reales (en `~/UndreoCol-fotos-ocr/serie`, fuera del repositorio): leer la foto entera no la encuentra; con el recorte exacto de los dos renglones sí, pero es frágil (un margen distinto la pierde) y en el navegador sugirió «26 012630» por «26 012680» **pasando** la verificación (fecha válida + prefijo = año) e incluso con dos recortes de acuerdo. Para retomarlo: 30–50 fotos del recuadro, plantillas de esta tipografía (como `digitTemplates`) y medir **cero** equivocadas antes de ofrecerlo. Mientras tanto, red de seguridad: si la serie escrita difiere en un dígito de otra registrada, la app pregunta.

### R10. Licencia
**Propietario** (decisión del usuario, 2026-11-21): © Mateo Castro, uso solo con suscripción y licencia emitida por él ([LICENSE](LICENSE)). La base PAMSIMAS es MIT: su aviso se conserva en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), que va en el paquete como `AVISOS-DE-TERCEROS.md`.
- **Dependencias nuevas:** antes de agregarlas, revisar su licencia (`composer licenses --no-dev`, `npx license-checker`). Permitidas: MIT, BSD, ISC, Apache-2.0. LGPL solo como biblioteca sin modificar y reemplazable (hoy dompdf: la licencia propia lo exceptúa en su punto 5). **Nunca GPL/AGPL** (nette/* tiene doble licencia y se usa bajo BSD-3).
- **El repositorio de código sigue PÚBLICO** (decisión del usuario, 2026-11-21: así conserva GitHub Pages, las descargas y las revisiones automáticas gratis), pero con un aviso legal contundente: [AVISO-LEGAL.md](AVISO-LEGAL.md) y un recuadro al inicio del README. Límites que conoce el usuario: los términos de GitHub permiten ver y hacer *fork* dentro de GitHub, y los commits anteriores a `f3fc63a` conservan la licencia MIT (no se puede revertir para quien los tenga).

### R12. Licencia por suscripción
- Clave `UNDREOCOL1.<datos>.<firma>`, firmada con **Ed25519** por el proveedor. El sistema la valida **sin internet** con la llave pública de [be/config/licencia.php](be/config/licencia.php) (`sodium` o `paragonie/sodium_compat`).
- La llave **privada** vive SOLO en el PC del proveedor (`~/.undreocol/licencia-privada.key`, permisos 600). Nunca va en git ni en el instalador. Si se pierde, no se pueden emitir licencias para esa llave pública. Herramienta: `php scripts/licencias/licencia.php crear-llaves | emitir --acueducto "..." --meses 12 | ver <clave>` (no va en el paquete).
- Estados ([LicenseService](be/app/Services/LicenseService.php)): `vigente`, `por_vencer` (≤ 15 días), `gracia` (vencida ≤ 10 días, todo funciona), `vencida`, `sin_licencia`, `invalida`, `otro_equipo`. Los cuatro últimos = **solo consulta**: [EnsureLicenseActive](be/app/Http/Middleware/EnsureLicenseActive.php) responde **402 `LICENSE_INACTIVE`** a las escrituras, salvo instalar la licencia, la cuenta propia, imprimir, informes y fotos de lecturas ya registradas. **Los datos nunca se borran ni se bloquean.** Las lecturas que el celular no logre enviar quedan en su cola y entran solas, sin duplicarse, al renovar.
- Contra el reloj atrasado: se guarda `ultima_fecha_vista` y se usa si el reloj marca una fecha anterior.
- La clave se guarda en `settings.licencia` (va en las copias de seguridad). Se instala en *Ajustes → Licencia* («Tengo una clave»), con `php artisan undreocol:licencia <clave>` o en el instalador (`-ClaveLicencia`).
- **Copia de seguridad de la llave maestra** (firma licencias **y** actualizaciones: perderla deja a los PC sin actualizaciones; filtrarla permite falsificarlas): `scripts/licencias/respaldar_llave.sh [carpeta-de-la-USB]` (también desde el gestor, «Copia de seguridad de la llave maestra»). Cifra con OpenPGP **AES-256** (s2k SHA-512 iterado al máximo, llavero temporal aparte) usando una **frase de 6 grupos** que genera el sistema; se escribe en papel, se pide copiarla de vuelta y se guarda **separada** de la USB. Antes comprueba que la llave corresponda a la llave pública de `be/config/licencia.php`; después **descifra la copia de la USB** y verifica que sea idéntica (y que no abra con otra frase). La USB lleva `LEAME.txt`, `huella.txt`, `llave-publica.txt`, el registro cifrado y `restaurar_llave.sh` (comprueba la huella; no pisa otra llave sin `--reemplazar`). Dos USB, misma frase, dos lugares. Bitácora sin secretos: `~/.undreocol/respaldos-llave.log`. Prueba: `scripts/licencias/probar_respaldo_llave.sh` (12 verificaciones, llave de prueba).
- **Gestor con ventanas** (para el proveedor): `scripts/licencias/gestor-licencias.sh`, con ícono en el escritorio (`--instalar`). Permite emitir, renovar (suma desde el vencimiento, sin perder días), ver licencias con los días que quedan y revisar claves. Usa el registro `~/.undreocol/licencias.csv` y guarda cada clave en `~/Documentos/UndreoCol-licencias/`. Necesita Zenity.
- `LICENCIA_EXIGIR=false` **solo** en pruebas (phpunit.xml, servidores de HARNESS §3, instancias de prueba del instalador). `LicenseTest` (7 tests) y `LicenseOnlineTest` (10) prueban la licencia con un par de llaves propio de la prueba.
- **Activación en línea (desde 2026-11-22):** servidor propio en Cloudflare Workers + D1, plan gratis ([servidor-licencias/](servidor-licencias/)). Mateo entra a `<servidor>/panel`, crea el acueducto (nombre, correo, meses) y el panel le da una **contraseña temporal** (`xxxx-xxxx-xxxx`) y el mensaje listo para WhatsApp. El PC se activa con `POST /api/activar` (correo, contraseña, `instalacion`, `equipo`) y recibe una licencia firmada con `inst` (32 hex = sha256 del identificador del PC) y un **secreto** para renovar (`POST /api/renovar`, sin contraseña). Una cuenta = un PC (`max_instalaciones`); el mismo PC puede reactivarse; «liberar» en el panel permite pasar a un PC nuevo. Contraseñas con PBKDF2-SHA256 (30.000 iteraciones), 8 intentos por correo cada 15 min, sesión del panel con galleta HttpOnly + SameSite=Strict, CSRF por `Origin`, CSP.
  - **Verificación en dos pasos del panel** (2026-11-24): TOTP RFC 6238 (Google/Microsoft Authenticator) en `/panel/seguridad`, con QR (`qrcode`, MIT) y 8 códigos de emergencia de un solo uso (guardados como hash). Tras la contraseña, la sesión queda `verificada = 0` (15 min) hasta escribir el código; no se acepta dos veces el mismo paso (`totp_ultimo`); 6 intentos cada 15 min. Si se pierde el celular y los códigos: `node crear-admin.mjs --remote mateo --sin-2fa`. No se usó Cloudflare Access porque, sin dominio propio, protegería todo el servidor (los PC no podrían activar ni renovar).
  - **Salud de cada PC**: `/api/renovar` y `/api/activar` reciben `salud` (versión, copias por destino con `ok` y `ultimo_ok`, disco libre). El servidor limpia todo (`limpiarSalud`: fechas ISO, textos cortos, números) y lo guarda en `instalaciones`; nunca datos de suscriptores. El panel muestra la columna **Salud** (rojo: sin copias o copia de más de 3 días, disco < 2 GB; amarillo: copia de más de 36 h, disco < 5 GB, sin conexión hace más de 7 días). El PC lo manda al renovar (copia diaria y al abrir el sistema). `LicenseOnlineService::health()` lee `datos/config/estado-copias.json`.
  - **Copias de la base del panel**: tarea programada (lunes 8:00 UTC) y botón «Hacer una copia ahora» en `/panel/respaldos` → KV `RESPALDOS` (se conservan 12; sin sesiones ni intentos). Descarga en JSON; restaurar con `node restaurar-respaldo.mjs copia.json --local|--remote` (pide escribir RESTAURAR). Además D1 guarda 7 días de historia (Time Travel). `desplegar.sh` crea el KV la primera vez.
  - En el sistema: [LicenseOnlineService](be/app/Services/LicenseOnlineService.php) (activar, renovar, `renewIfDue` cada 6 h como mínimo al consultar la licencia), `php artisan undreocol:activar <correo>` (contraseña en `UNDREOCOL_CONTRASENA` o pedida oculta), `undreocol:licencia --renovar` (lo llama la copia diaria). El secreto se guarda cifrado (`Crypt`) en `settings.licencia`. Al activar, el **primer administrador** queda con el correo y la contraseña de la cuenta y `must_change_password`.
  - Identificador del PC = sha256(id aleatorio guardado en `settings.instalacion` + `UNDREOCOL_EQUIPO`). El instalador escribe `UNDREOCOL_EQUIPO` = MachineGuid de Windows en el `.env` **siempre con el valor del PC actual** (`Asegurar-AjustesBase`), así una base restaurada o copiada en otro PC queda en estado **`otro_equipo`** (solo consulta) hasta reactivarla allá.
  - La firma la hace el servidor con la **misma llave maestra** (secreto `LLAVE_PRIVADA` de Cloudflare), así que las claves manuales siguen valiendo. Publicado el 2026-11-22 en <https://undreocol-licencias.undreocol-servidor-licencias.workers.dev> (panel: `/panel`; cuenta de Cloudflare de Mateo; base D1 `undreocol-licencias`). Dirección del servidor: valor por defecto de `LICENCIA_SERVIDOR` en [be/config/licencia.php](be/config/licencia.php), que escribe `servidor-licencias/desplegar.sh`.
  - **Recuperar el acceso** (`POST /api/auth/recuperar`, 5 intentos cada 15 min): correo + contraseña nueva del panel → `recoverAdmin` reactiva el mismo PC en el servidor y deja al administrador con esa contraseña y `must_change_password`, cerrando sus sesiones. Reemplaza el código por correo (OTP), que no llegaba porque las instalaciones usan `MAIL_MAILER=log`; *Mi cuenta* cambia la contraseña con la actual. Las contraseñas temporales sirven hasta 24 h después de su primer uso (`acueductos.clave_usada`, migración `0002`); «Contraseña nueva» las reinicia. El panel tiene «Mi contraseña» (`/panel/mi-clave`).
  - Pruebas: `LicenseOnlineTest` (10, con `Http::fake`) y `servidor-licencias/pruebas/probar.sh` (servidor local con Wrangler + el sistema Laravel real activándose contra él; T39).
- Límite honesto: el código PHP va legible en el PC del acueducto, así que alguien con conocimientos podría quitar el control. La protección real es el contrato más la licencia; el control técnico evita el uso casual sin pagar.

### Terminología

| Código interno (indonesio) | En pantalla |
|---|---|
| pelanggan | suscriptor (códigos `SUS-001`) |
| petugas | lector / cobrador (códigos `LEC-001`) |
| setoran | entrega (de dinero a caja) |
| kwitansi / tagihan | recibo (`REC-…`) / factura |
| kas tunai / kas qris | caja efectivo / (QRIS: solo historial) |
| método `nequi` / `daviplata` / `transferencia` / `tunai` | Nequi / Daviplata / Transferencia bancaria / Efectivo (cada uno con su caja) |
| dusun / rw / rt / kampung | sector / zona / manzana / barrio |
| admin_fee | cargo fijo (por defecto "Mantenimiento alcantarillado") |
| denda | recargo por mora |

---

- **Panel en tiempo real (desde 2026-11-30):** cada PC manda `POST /api/latido` (instalación, secreto, `salud`, `uso`) **cada 10 minutos** desde la tarea «UndreoCol - Actualizaciones» (`undreocol:latido`, primera línea de `actualizar-en-linea.ps1`). El Worker valida el secreto con **una lectura** de D1 y pasa el estado al **Centro** ([centro.js](servidor-licencias/src/centro.js)): un Durable Object con SQLite (gratis) que lo guarda en memoria y lo reparte por **WebSocket hibernable** (`/panel/vivo`, solo con sesión del panel y mismo origen) a los paneles abiertos. **D1 solo se escribe si el estado cambió o cada 6 horas** (`persistir`); el disco del Centro, como mucho cada 5 minutos. «En línea» = último latido hace menos de 25 minutos. La página `/panel` la dibuja el navegador con `modeloPanel()` (D1 + estado en vivo; también en `/panel/estado.json`) y [vivo-cliente.js](servidor-licencias/src/vivo-cliente.js); la política de seguridad usa un **nonce** solo para ese script. `uso` = solo tres conteos (suscriptores, lectores activos, lecturas del mes): el servidor descarta cualquier otro campo. **Capacidad del plan gratis** (100 000 peticiones al día de Workers y 100 000 del Durable Object): cada PC gasta 144 de cada una, o sea ~690 PC como tope teórico, ~500 con holgura para el panel. Pruebas: `servidor-licencias/pruebas/probar.sh` (API, WebSocket, ahorro de escrituras) y `probar-navegador.sh` (Chromium real: el latido cambia la pantalla sola). Backend: `LicenseOnlineTest` (15). Publicar: `servidor-licencias/desplegar.sh` (aplica la migración 0004 y la del Durable Object).
## 5. Decisiones tomadas

| Fecha | Decisión |
|---|---|
| 2026-11-19 | Una instalación por acueducto (SQLite propio). No multi-tenant. |
| 2026-11-19 | Tarifa: `consumo (m³) × valor del m³ + cargo fijo`. Cargo fijo = mantenimiento del alcantarillado ($ 5.000). Sin estratos ni subsidios. |
| 2026-11-19 | Formato del recibo editable por acueducto, incluido el logo. |
| 2026-11-19 | Medidores analógicos con lectura por foto/OCR; digitales más adelante. |
| 2026-11-20 | El nombre es **UndreoCol** (kit en `undreocol_brand_kit/`). Verde del kit para símbolo y acentos; **#007A55** para textos y botones (el #06A96F del kit da 3:1, no pasa AA). Los tonos "info" siguen azules (significado, no marca). |
| 2026-11-20 | Foto obligatoria; OCR en el celular solo como sugerencia (el lector confirma); cámara nativa en vez de `getUserMedia` (no exige HTTPS). |
| 2026-11-19 | Rutas en español: `/sitio`, `/admin/...`, `/lector/...`. |
| 2026-11-19 | Pagos solo en la oficina, por Nequi, Daviplata o transferencia bancaria; sin pagos en línea. Medios configurables por acueducto (efectivo opcional). |
| 2026-11-19 | El lector solo lee medidores; el administrador registra los pagos (sin rol de cajero aparte). |
| 2026-11-19 | Se mantiene la regla de recibo impreso antes de cobrar, para cobrar siempre el valor del recibo vigente. |

---

## 6. Trampas conocidas

| # | Trampa | Cómo evitarla |
|---|---|---|
| T1 | `php artisan serve` **no pasa** variables como `DB_DATABASE` al proceso hijo: termina usando el `.env` | Usar `php -S` desde `be/public` (sección 3) |
| T2 | `php -S` desde `be/` responde 500/HTML en `/api/*` (`index.php` no encontrado) | Ejecutarlo desde `be/public` |
| T3 | `Setting::updateOrCreate([... 'value' => json_encode(...)])` codifica dos veces; quien lee recibe texto y cae a los valores por defecto sin avisar | Pasar arreglos o escalares |
| T4 | Al reemplazar un formateador por el central, una función local con el mismo nombre queda llamándose a sí misma (recursión infinita) | Compilar (`npm run build`) tras cada reemplazo masivo; TypeScript lo marca como conflicto de import |
| T5 | Un reemplazo de texto que admite cualquier espacio como límite cambia códigos (`'Belum Input Meter'` → roto) | Reemplazar solo literales completos o texto JSX; revisar comparaciones (`===`, `includes`, `startsWith`) |
| T6 | Una prueba de navegador sin login exitoso "pasa" mostrando solo el login | `smoke_ui.mjs` falla si sigue en `/login`; revise las capturas |
| T7 | Los detectores por lista de palabras no ven modales cerrados ni palabras cortas ("Meter Ini") | `check_i18n.py` más la prueba de humo más la revisión de capturas |
| T9 | `npm audit fix --omit=dev` elimina las dependencias de desarrollo de `node_modules` (falta `tsc` y no compila) | Usar `npm audit fix` sin `--omit=dev`; si pasó, `npm ci` |
| T10 | En tests de Laravel, el usuario autenticado se reutiliza entre peticiones del mismo test (un token de lector "hereda" al administrador) | `$this->app['auth']->forgetGuards()` antes de cambiar de token |
| T11 | `Artisan::output()` vacía el buffer al leerlo | Leerlo una vez y guardarlo en una variable |
| T12 | El celular envía horas ISO en UTC: una lectura de las 9 p. m. en Colombia es "mañana" en UTC; guardarla sin convertir cambia el día | `MeterReadingService::normalizeRecordedAt()` convierte a `config('app.timezone')` |
| T13 | Esperar "que desaparezca el texto X" puede pasar durante un estado intermedio ("Sincronizando...") | Esperar el estado final explícito ("Al día" / "1 por revisar") |
| T14 | Un Chromium de una prueba anterior que sigue vivo conserva el puerto CDP: la prueba nueva se conecta a él y hereda **su** IndexedDB (cola vieja), lo que da fallos intermitentes | `e2e_sin_conexion.mjs` se niega a arrancar si el puerto 9335 está ocupado y mata el navegador también al fallar |
| T15 | Repetir las pruebas seguidas da `429` en el login: el límite de intentos vive en la caché de archivos, que `migrate:fresh` no borra | `php artisan cache:clear` (con las mismas variables de la base) o esperar un minuto |
| T16 | El service worker y `getUserMedia` exigen **HTTPS** (salvo `localhost`). Por `http://IP-de-la-oficina` la cola en IndexedDB funciona, pero recargar la app sin señal no abre nada | Servir con HTTPS en el despliegue (punto 5). Por eso la foto usa la cámara nativa y no `getUserMedia` |
| T17 | El OCR da resultados distintos en Node (prototipo con sharp) y en Chrome (canvas): el rodillo a medio girar sale "ilegible" en uno y "0 dudoso" en el otro | Validar el OCR en navegador real (la prueba e2e) y aceptar los dos comportamientos si el dígito queda marcado como dudoso |
| T18 | La disco `local` de Laravel apunta a `storage/app` (no a `storage/app/private`): fotos de medidores, soportes de pago, logos y recibos viven en `storage/app/…` | Las copias respaldan **todo** `storage/app` (HARNESS §8) |
| T19 | `RefreshDatabase` envuelve cada test en una transacción y SQLite no permite `VACUUM` dentro de una | `RespaldoCommandsTest` usa `DatabaseMigrations` |
| T20 | `$_ENV['LARAVEL_STORAGE_PATH']` se lee al construir la app, **antes** de cargar el `.env`: poner la ruta en el `.env` no funciona | `bootstrap/ruta-datos.php` (lo escribe el instalador, ignorado por git) y `bootstrap/app.php` llama `useStoragePath` |
| T21 | `routes/web.php` tiene una función anónima: `route:cache` falla. Y con `config:cache`, `env()` devuelve `null` (el seeder lo usa) | Solo `config:cache` + `view:cache`, siempre **después** de migrar y sembrar (`Optimizar-App`) |
| T22 | En PowerShell una función llamada `Restic` se come al ejecutable `restic` (`Get-Command` devuelve la función y `.Source` queda vacío) | Funciones con verbo: `Invocar-Restic`; `Get-Command -CommandType Application` |
| T23 | Windows PowerShell 5.1 lee los `.ps1` sin BOM como ANSI: las tildes se rompen. Y con `$ErrorActionPreference='Stop'`, `2>&1` sobre un programa nativo lanza excepción por cada línea de error | Todos los `.ps1` en UTF-8 **con BOM**; `Ejecutar` baja a `Continue` alrededor del programa. Sin sintaxis de PowerShell 7 (`?:`, `??`, `&&`) |
| T24 | restic reintenta ~15 min si el servidor no responde (sin internet): la copia o la actualización parecen colgadas | `Probar-Conexion` (TCP, 8 s) antes de usar R2; el destino se marca no disponible |
| T25 | En este equipo hay un proxy de salida (`http_proxy`): `curl`/Chromium hacia la IP de la LAN dan 502/`ERR_TIMED_OUT`; y con `--proxy-server=direct://` Chromium se cuelga en Google Fonts | `curl --noproxy '*'` (`pruebas/comun.sh`), y en las e2e el proxy solo para internet con `--proxy-bypass-list=<IP de la LAN>` |
| T26 | `chrome --ignore-certificate-errors-spki-list` compara contra los certificados que **envía el servidor** (hoja + intermedia), no contra la raíz | Las e2e pasan `CA_CERT=root.crt,intermediate.crt` |
| T27 | `pkill -f chrome-headless-shell` (o cualquier patrón) dentro del mismo comando mata a la propia shell, que contiene ese texto | Listar PID con `ps` y filtrar, o usar PID guardados (`servidor.pids`) |
| T28 | Servidores de pruebas anteriores vivos siguen ocupando los puertos 8443/8080/8000. Caddy usa SO_REUSEPORT, así que **no** da error al arrancar: la mitad de las conexiones llegan al viejo, con **otra CA**, y curl falla al azar (código 60) | `detener_prueba <raiz>` antes de reinstalar; `instalar_prueba` se niega a arrancar si los puertos están ocupados (`puertos_libres`) |
| T29 | `windows.php.net` mueve las versiones viejas de PHP de `/releases` a `/releases/archives` | `versiones.psd1` trae las dos URL y la huella SHA-256 |
| T30 | En Windows PowerShell 5.1, `Invoke-WebRequest -Headers @{Host=...}` lanza excepción (cabecera restringida de `HttpWebRequest`); y pedir `https://127.0.0.1` a Caddy no trae SNI de la IP, así que no encuentra certificado. La comprobación final del instalador fallaba siempre en Windows | `Servidor-Probar` pide `https://IP/api/health` (la dirección real de los celulares), sin proxy; en 5.1 con `HttpWebRequest`, en 7 con `-SkipCertificateCheck -NoProxy`. Se ejecuta también en las pruebas de Linux |
| T31 | Con SQLite en modo WAL, poner una `database.sqlite` nueva junto a un `-wal`/`-shm` viejo la daña | `Quitar-ArchivosBase` (servidor detenido) antes de reemplazar la base al restaurar o volver atrás; al apartar una base se apartan también sus `-wal`/`-shm` |
| T32 | Si la actualización fallaba **antes** de cambiar el código (p. ej. al hacer la copia local), la vuelta atrás copiaba esa copia, quizá a medias, encima de la base viva | La base se devuelve solo si `$cambioHecho` (ya se cambió el código y pudo correr una migración) |
| T33 | Cada dirección (`https://IP`) es un sitio distinto para el navegador: si cambia la IP del PC, las lecturas **sin enviar** de los celulares quedan en IndexedDB bajo la dirección vieja y no se envían a la nueva | IP reservada en el router (guía §2). `CAMBIAR-IP` y la restauración avisan y piden confirmar; lo recomendado es devolverle al PC su IP de antes |
| T34 | Confiar solo en el código de salida de PowerShell: si no arranca, NSIS deja `$0` como estaba; y un `powershell.exe` falso o bloqueado (Wine trae uno de mentira) devuelve 0 sin hacer nada. El instalador decía «quedó listo» sin instalar | `ClearErrors` + `StrCpy $0 "no-inicio"` antes de `ExecWait`, revisar `${Errors}`, y exigir la **prueba**: `datos\config\instalacion-completa.txt` (o `VERSION.txt` = versión nueva al actualizar) |
| T35 | NSIS es un programa de 32 bits: en Windows de 64 bits, `$SYSDIR` apunta a `SysWOW64` y se abriría el PowerShell de 32 bits | `${DisableX64FSRedirection}` y `SetRegView 64` en las secciones |
| T36 | Probar el `.exe` con Wine: el Wine del equipo solo trae 32 bits (`wine32`), así que el instalador real se niega («necesita 64 bits»). En Xvfb no hay gestor de ventanas, por eso los clics de `xdotool` no llegan | Compilar con `-DPRUEBA_UI` (salta solo la comprobación de 64 bits; nunca para publicar) y usar `xdotool windowfocus --sync` + teclado (Tab, flechas, Enter) |
| T39 | `wrangler dev` (servidor de licencias local) usa las variables del proxy también para hablar consigo mismo y, al arrancar, intenta bajar datos de Cloudflare (`Request.cf`): tarda ~35 s, se reinicia y deja procesos `workerd` vivos ocupando el puerto | Arrancarlo con `CLOUDFLARE_CF_FETCH_ENABLED=false WRANGLER_SEND_METRICS=false NO_PROXY=localhost,127.0.0.1` y **con** el proxy puesto (quitarlo del todo también lo cuelga: la primera respuesta tarda ~15 s y las siguientes no llegan). Cerrar al final el proceso **y todos sus descendientes** (así lo hace `servidor-licencias/pruebas/probar.sh`) |
| T41 | En `probar.sh`, `printf '%s' "$X" \| grep -q ...` y `c ... \| grep -q ...` fallan **a veces** (con `set -o pipefail`): `grep -q` termina al primer acierto y el otro lado recibe SIGPIPE. Con la página del panel (más grande desde el Centro de control) pasó siempre | Capturar en una variable y comparar con `[[ "$X" == *"texto"* ]]` |
| T42 | El código de la app del celular (TOTP) no se puede reutilizar: tras una restauración de la base queda el «último paso usado» de la copia | La prueba espera al paso siguiente antes de volver a entrar con código (`PASO_G3` en `probar.sh`) |
| T43 | En un Worker, `Function.prototype.toString()` de funciones propias trae envolturas de esbuild (`__name`): no sirve para compartir código con el navegador | El JavaScript del navegador va aparte, como texto, en `vivo-cliente.js` (sin comillas invertidas ni `${`) |
| T45 | **SQLite «database is locked» aunque haya `busy_timeout`:** una transacción DEFERRED (la de SQLite por defecto) que primero lee y luego escribe falla AL INSTANTE si otro proceso escribió en el medio (SQLite no espera para no trabarse). Lo encontró la prueba de carga con 2 cajeros cobrando: 7 de 60 pagos con error 500, uno de ellos guardado | `config/database.php`: `transaction_mode` = `IMMEDIATE` (Laravel 12 + PHP 8.4) y `busy_timeout` 15000 por defecto. Comprobar con `scripts/carga_usuarios.mjs` |
| T46 | **Archivos de `/storage/...` rotos en Windows:** Caddy solo pasaba `/api/*` a Laravel y no existía el enlace `public/storage`; las pruebas no miraban imágenes | `handle_path /storage/*` en el `Caddyfile` sirve `datos\storage\app\public` directamente (sin enlaces simbólicos). `prueba_https_sin_conexion.sh` lo comprueba |
| T44 | `syncNow()` llamado mientras otra sincronización corría devolvía **esa misma** ejecución: lo guardado en el medio (una segunda lectura, una constancia de recibo) esperaba la sincronización automática (60 s). Y en las pruebas e2e, recargar la página en el mismo instante en que se guarda algo deja ese algo para la siguiente sincronización | Desde 2026-12-05 `syncNow` encadena **una** ejecución más al terminar la actual. En las pruebas, esperar a que la cola quede vacía antes de navegar (`e2e_recibo.mjs`). Ojo: `pkill -f "php -S…"` dentro del mismo comando que arranca `php -S` se mata a sí mismo; usar `php -[S]` y comandos separados |
| T41 | **GitHub marca la cuenta** (automático; pasó con `digita1web` el 2026-11-28): sin sesión, perfil, repositorio, versiones y página dan **404**, pero con el token todo se ve y `git push` funciona. Rompe la descarga del instalador y las actualizaciones de los PC | Comprobar con y sin token (`curl` a `api.github.com/users/<cuenta>`). Activar 2FA y pedir revisión en support.github.com/contact/reinstatement. Mientras tanto: kit USB y no publicar. Se restableció en un día |
| T40 | **Control Inteligente de Aplicaciones** (Smart App Control, Windows 11): bloquea todo `.exe` sin firma digital y sin reputación, con solo el botón «De acuerdo» (no hay «Ejecutar de todas formas»). Pasó con `UndreoCol-Instalador.exe` en el primer PC Windows real (2026-11-27). Según Microsoft, deja pasar lo que tiene firma válida de una autoridad reconocida. El kit USB no lo evita (es el mismo archivo) | Hoy: desactivarlo con permiso del acueducto (guía §3; en Windows actualizado desde abril de 2026 se puede volver a encender). De fondo: **firmar** el instalador, el desinstalador y, si hace falta, los `.exe` y `.ps1` internos (CONTINUIDAD §5.5). Sin probar todavía: si bloquea `php-cgi.exe`, `caddy.exe` o `restic.exe` con él encendido |
| T8 | La validación de Laravel muestra claves crudas (`validation.required`) si `APP_LOCALE` no tiene archivo de idioma | `APP_LOCALE=es`, `APP_FALLBACK_LOCALE=en`; textos en `be/lang/es/validation.php` |

---

## 7. Pendientes conocidos

1. **Dependencias de compilación:** 4 avisos moderados de npm en `glob`/`minimatch` (vía `vite-plugin-pwa`/`workbox-build`, solo al compilar); corregirlos exige bajar `vite-plugin-pwa` de versión mayor.
2. **Restos de QRIS / entregas:** el código `qris` y las pantallas de entregas (`/admin/verificar-entregas`, fuera del menú) quedan solo para bases con historial; `qris_proof_path` en `payments` y el flujo de entregas del seeder demo siguen existiendo.
3. **OCR medido con 9 fotos reales** (R11): 87 % de rodillos, 5 de 9 lecturas exactas, 0 errores sin aviso. Falta: más fotos (20–50) para afinar el último rodillo (6↔8 con reflejo) y medir en un celular de gama baja; en producción, `ocr_value` frente a la lectura confirmada da la tasa real.
4. **Datos demo** (`PamsimasSeeder`, `SEED_DEMO_DATA=true`) y repositorios *mock* del frontend siguen con nombres y zonas de Indonesia; los usan 11 archivos de test.
5. Los documentos de referencia de PAMSIMAS en `docs/requirement`, `docs/tutorial`, `docs/keadaan-saat-ini` y `docs/template` siguen en indonesio, solo como historia (índice en [docs/README.md](docs/README.md)); `docker-compose.yml` sin adaptar (no se usa Docker).
6. Anclas del sitio público en indonesio (`/sitio#peta-air`, `#pemasukan`).
7. El frontend no tiene ejecutor de tests unitarios; `toWhatsappNumber` se probó con un script aparte.

---

## 8. Instalación en Windows (punto 5) — sección técnica

Guía para el usuario: [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md). Código: [instalacion/](instalacion/).

### 8.1 Arquitectura de la instalación

```
C:\UndreoCol\
  app\           código (be\ con vendor sin dev, fe\dist) — se reemplaza al actualizar; be\.env se conserva
  datos\         NUNCA se toca: database.sqlite · storage\ (app\, framework\, logs\) · caddy\ (CA y certificados)
                 · config\ (Caddyfile, instalacion.json, copias.json, restic.clave, r2.env) · logs\ · anterior\
  herramientas\  php\ (zip oficial NTS vs17 x64) · caddy\ · restic\   (versión y SHA-256 en versiones.psd1)
  scripts\ plantillas\ *.bat   copia de lo del paquete (las tareas no dependen de la carpeta descargada)
```

- **Paquete:** `instalacion/construir_paquete.sh` → `UndreoCol-<versión>-windows.zip` (~30 MB): frontend compilado con `VITE_API_BASE_URL=/api`, backend con `composer install --no-dev`, sin tests ni `.env`. PHP/Caddy/restic **no** van dentro: el instalador los descarga y **se detiene si la huella SHA-256 no coincide** (`versiones.psd1`; los tres hashes se verificaron contra las descargas reales). Se pueden dejar los zip en `descargas\` para instalar sin internet.
- **Datos fuera del código:** `be/bootstrap/ruta-datos.php` (T20) + `DB_DATABASE` absoluta en el `.env`. `.env` de producción: `APP_ENV=production`, `APP_DEBUG=false`, `APP_TIMEZONE=America/Bogota`, `APP_LOCALE=es`, `LOG_CHANNEL=daily`, contraseña inicial aleatoria de 14 caracteres que se **borra** del `.env` tras sembrar (R8).
- **Servidor:** una sola opción, **Caddy 2** (Apache‑2.0): HTTPS con **CA interna propia** (`tls internal` sobre la IP), HTTP/2, sirve `fe/dist` (con vuelta a `index.html`; `sw.js`/`index.html` sin caché, `/assets` inmutables) y pasa `/api/*` a **2 a 4 procesos `php-cgi`** según la memoria del PC (FastCGI desde `127.0.0.1:9000`; 4 GB → 2, hasta 9 GB → 3, más → 4: `Procesos-PhpRecomendados` en `comun.ps1`; `servidor.ps1` lanza exactamente los puertos que lista el `Caddyfile`; en Windows cada php-cgi atiende una petición a la vez). Puerto 80 solo sirve `/ca.crt` (la CA raíz para los celulares) y redirige el resto. Descartado: mkcert (MIT) porque igual exige un servidor TLS aparte y su CA raíz queda en el PC de quien lo usó; Caddy ya incluye la CA.
- **Arranque:** tarea programada `UndreoCol - Servidor` (al iniciar el sistema, SYSTEM, sin límite de tiempo, reinicio automático) que ejecuta `servidor.ps1`, un supervisor que relanza php‑cgi y Caddy si caen. Tarea `UndreoCol - Copia diaria` con dos disparadores, 13:00 y 16:30 (antes del cierre, 5–6 p. m.; `horas` en `copias.json`, y las configuraciones viejas con `hora` reciben también la de la tarde), `StartWhenAvailable`. Firewall: regla TCP 80/443 solo **perfil Privado**; el instalador ofrece marcar la red como Privada. Suspensión desactivada (`powercfg`). Visual C++ Redistributable (firma Microsoft verificada).
- **SQLite en producción:** `DB_JOURNAL_MODE=wal`, `DB_BUSY_TIMEOUT=15000`, `DB_SYNCHRONOUS=normal` (`config/database.php` los lee del `.env`; sin valor, como en desarrollo y tests, quedan los de SQLite). Con 4 php‑cgi escribiendo a la vez, WAL deja leer mientras otro escribe. `Asegurar-AjustesBase` los agrega a `.env` viejos al restaurar o actualizar (T31).
- **php‑cgi se recicla:** cierra solo tras `PHP_FCGI_MAX_REQUESTS` peticiones (5000). El supervisor lo relanza en ~1 s, y `php_fastcgi` tiene `lb_try_duration 10s`: mientras tanto Caddy manda la petición a otro proceso, en vez de responder 502.
- **Alerta de copias:** `ALERTA-COPIAS-UNDREOCOL.txt` en el Escritorio público si algún destino no tiene copia buena en 36 h (la revisa la copia y el supervisor cada 30 min).

### 8.2 Copias cifradas (restic 0.20, BSD‑2)

- Un repositorio **por destino** con la **misma clave** (24 caracteres aleatorios en `datos\config\restic.clave`, ACL solo SYSTEM y Administradores): `<USB>:\UndreoCol-copias` (la USB se busca por **etiqueta `UNDREOCOL`**) y `s3:https://<cuenta>.r2.cloudflarestorage.com/<bucket>` (llaves en `r2.env`, también con ACL). Nada de esto va en el repositorio de código; el papel es la copia de la clave (Anexo B del documento).
- Contenido: `copia-temporal\` (base consistente con `php artisan undreocol:respaldo` = **`VACUUM INTO` + `integrity_check`**, nunca el archivo abierto; `.env`; `datos\caddy` — la CA, para que un PC nuevo **no** obligue a reinstalar el certificado en los celulares —; `instalacion.json`; `copias.json`; `resumen.txt` de `undreocol:verificar`) y `storage/app` (fotos, soportes, logos, recibos). La carpeta temporal (sin cifrar) se borra siempre al terminar.
- Retención: `forget --keep-last 1 --keep-daily 7 --keep-weekly 4 --prune` y `restic check` en cada corrida. Códigos de `respaldar.ps1`: 0 todo bien · 1 un destino falló y otro guardó · 2 ninguno guardó.
- **Restauración** (`restaurar.ps1`, o `INSTALAR.bat` → 2): abre el repositorio, restaura a una carpeta temporal (`--verify`), coloca base, fotos, CA, `.env` (reescribe `DB_DATABASE` y la IP) y vuelve a correr migraciones; compara las cifras con `resumen.txt` (sale con 1 si difieren). Si hay datos, exige `-Forzar` y los guarda en `datos\anterior-…`.
- **Actualización** (`actualizar.ps1`): copia cifrada `antes-de-actualizar` (si ninguna se guarda, **no actualiza**) → copia local en `datos\anterior\` → cambia solo `app\` → `migrate --force` → comprueba que las cifras no cambiaron; si algo falla vuelve a `app.anterior-…` y restaura la base de la copia local.

### 8.3 Comandos de verificación artisan

`php artisan undreocol:respaldo <archivo.sqlite>` y `php artisan undreocol:verificar` (cuenta usuarios, suscriptores, lecturas, facturas, pagos, fotos registradas y fotos que faltan en disco; sale con 1 si faltan). `RespaldoCommandsTest` (4 tests).

### 8.4 Pruebas en Linux (los **mismos** scripts de PowerShell con PowerShell 7)

Herramientas en `~/.local/bin`: `pwsh` 7.7 (MIT), `caddy` 2.11.9, `restic` 0.20.0 y `rclone` 1.76 (**solo** como servidor S3 falso para probar el cliente S3 de restic; no se instala en ningún cliente). `php`, `node` y Chromium como en §1.

```bash
instalacion/pruebas/probar_todo.sh /tmp/undreocol-pruebas      # ~10 min: construye el paquete y corre las 4 pruebas
```

| Prueba | Qué demuestra |
|---|---|
| `prueba_https_sin_conexion.sh` | `instalar.ps1` real; HTTPS con la CA propia sobre una **IP que no es localhost**; HTTP/2; `/ca.crt` = raíz; Chromium confía solo en esa CA, contexto seguro, y `e2e_sin_conexion.mjs` completa (**recarga sin red abre la app**, 3 lecturas con foto, conflicto, OCR sin red, fotos suben) |
| `prueba_restauracion.sh` | `configurar-copias.ps1` + 2 copias a USB y "R2"; **nada legible** en los repositorios y clave equivocada = no abre; "PC nuevo" con `instalar.ps1 -Restaurar` desde "R2": cifras idénticas, **fotos idénticas byte a byte**, **misma CA** (los celulares no reinstalan), mismo `APP_KEY`, el administrador entra con su contraseña, abre la foto restaurada |
| `prueba_actualizacion.sh` | Actualización con migración nueva sin tocar datos ni fotos; **se niega** si ninguna copia se guarda; avisa y sigue si una guardó; migración rota ⇒ **vuelta atrás automática** (base y código) |

`smoke_ui.mjs` y `e2e_sin_conexion.mjs` aceptan HTTPS (`SMOKE_CA_CERT` / `CA_CERT=root.crt,intermediate.crt`, T26; proxy, T25). Se corrió `smoke_ui` contra el PC "restaurado": suscriptores y lectores con los mismos datos, sin errores de consola.

### 8.6 Instalador `.exe` (NSIS)

```bash
instalacion/construir_instalador.sh [salida]   # paquete + PHP/Caddy/restic/VC++ verificados + makensis → UndreoCol-Instalador-<versión>.exe (~100 MB)
```

- **NSIS sin sudo:** `apt-get download nsis nsis-common` y `dpkg-deb -x` de cada `.deb` en `~/.local/nsis`. El script usa `~/.local/nsis/usr/bin/makensis` con `NSISDIR=~/.local/nsis/usr/share/nsis`. Licencia de NSIS: zlib.
- [instalacion/exe/undreocol.nsi](instalacion/exe/undreocol.nsi):
  - Asistente en español (MUI2), con la licencia propietaria (aceptación obligatoria), el **correo y la contraseña** del acueducto (la contraseña pasa a `instalar.ps1` por la variable de entorno `UNDREOCOL_CONTRASENA`, nunca en la línea de comandos), la clave manual opcional (valida el prefijo `UNDREOCOL1.`) o la opción *restaurar desde una copia*.
  - Copia el paquete a `$PLUGINSDIR` y ejecuta **los mismos** `instalar.ps1` / `actualizar.ps1` probados en Linux.
  - Si ya está instalado, **actualiza**. Si hay datos conservados de una desinstalación, **reinstala** y los recupera (`env.conservado`).
  - Crea accesos directos y la entrada en "Agregar o quitar programas", con un desinstalador (`desinstalar.ps1`) que **conserva los datos** salvo doble confirmación. Instalación sin ventanas: `/S /CLAVE=...`.
- **Programas incluidos** (`descargas\` del paquete, caché en `~/.cache/undreocol-descargas`): PHP, Caddy y restic con su SHA-256 de `versiones.psd1`; el VC++ de Microsoft con su firma verificada en el PC (no tiene huella fija). `-WX`: cualquier aviso de NSIS es error.
- **Sin firma de código:** SmartScreen muestra "Windows protegió su PC" (la guía explica *Más información → Ejecutar de todas formas*). Además, el **Control Inteligente de Aplicaciones** de Windows 11 (encendido en PC con Windows recién instalado) **bloquea el instalador sin opción de seguir** (T40). La firma de código deja de ser opcional para vender a PC nuevos; las opciones están en CONTINUIDAD §5.5.
- **Verificado en Linux:**
  - compila sin avisos;
  - contenido revisado con `7z l` (sin `.env` ni datos);
  - en Wine con `-DPRUEBA_UI` (T36): bienvenida, licencia (Siguiente bloqueado hasta aceptar), página de la licencia (cursor en «Correo»; rechaza un correo sin @, un correo sin contraseña y una clave inválida; un correo y una contraseña buenos pasan), avance limpio sin listar archivos y **error claro cuando PowerShell no instala** (T34).
  - Los scripts que llama (`-ArchivoResumen`, reinstalación, `desinstalar.ps1`) se prueban en `probar_todo.sh` (prueba 4).

### 8.8 Conectar un celular (código QR)

- **Administrador → Registros → Conectar un celular** (`ConnectPhonePage`): muestra un QR (librería `qrcode`, MIT) con `http://<host actual>/conectar`, que se puede imprimir. Si se abrió con `localhost`, avisa: el QR debe llevar la IP que usan los celulares.
- **Guía** [fe/public/conectar.html](fe/public/conectar.html): página autónoma, sin la app ni dependencias. La sirve **Caddy por HTTP** (puerto 80), porque el celular todavía no confía en la CA.
  - `handle /conectar` devuelve el HTML.
  - `handle /conectar/datos.js` devuelve `window.UNDREOCOL_HTTPS` con la dirección segura, generada en la plantilla.
  - Pasos: descargar `/ca.crt`, instalarlo (consejo: buscar «certificado» en Ajustes; pasos por marca, con Samsung detectado por el *user agent*) y abrir UndreoCol.
  - **«Comprobar»** hace `fetch(https…/api/health, {mode: 'no-cors'})`: si el celular confía en la CA se resuelve (✔); si no, falla (✘). Se verificó con un sitio de certificado válido y con uno autofirmado.
- **«Instalar app»** en la app del lector: [app/pwa/instalarApp.ts](fe/src/app/pwa/instalarApp.ts) captura `beforeinstallprompt` apenas carga la app (importado en `main.tsx`). El botón aparece solo si Chrome permite instalarla y la app aún no está instalada.
- La prueba 1 del instalador comprueba `/conectar` y `datos.js`. Lo que falta probar en Android real está en el Anexo A.
- **App del lector (APK), desde 2026-12-09:** [movil/](movil/) (Capacitor 8, MIT; Capacitor 9 exige Node 24). Una sola APK para todos los acueductos, **sin certificado dentro** (cada PC genera el suyo) y sin instalar nada en Ajustes. La app web va empaquetada: funciona sin señal igual que la PWA.
  - **Emparejamiento (patrón de ODK Collect «configurar con QR» + fijar el certificado por huella):** en *Lectores → su nombre → «Conectar celular (QR)»* ([PairingQrModal](fe/src/components/PairingQrModal.tsx)) el administrador genera `undreocol://emparejar?u=<https://IP>&f=<huella SHA-256 de la CA>&c=<código>`. El código (100 bits, vale 15 min, un solo uso) se guarda solo como hash (`pairing_codes`, [PairingService](be/app/Services/PairingService.php)); no lleva la contraseña. `POST /api/auth/emparejar` lo canjea por la sesión del lector (limitado a 10 intentos / 10 min por IP). Quien entra por QR no conoce la contraseña temporal, por eso `must_change_password` se apaga al canjear.
  - **Confianza:** [ConfianzaPlugin.java](movil/android/app/src/main/java/co/undreocol/lector/ConfianzaPlugin.java) baja `https://IP/ca.crt` (Caddy lo sirve también por HTTPS) **sin validar el canal**, comprueba que su SHA-256 sea **exactamente** la del QR y que sea una CA, la guarda en el almacenamiento privado y fija como única confianza del HTTPS nativo (`HttpsURLConnection.setDefaultSSLSocketFactory`). Solo acepta direcciones locales (192.168/16, 10/8, 172.16/12, `.local`); sin tráfico en claro (`usesCleartextTraffic=false`).
  - **HTTP nativo:** `CapacitorHttp` está activo: `fetch` y XHR de la app pasan por la capa nativa (así el WebView no necesita confiar en el certificado, y no hay CORS). Verificado en el código de Capacitor: no pisa la fábrica SSL por defecto y soporta `FormData` con archivos (fotos) como multipart.
  - **Construir:** `movil/construir_apk.sh` (necesita Android SDK, Java 17+). Firma con `~/.undreocol/apk-firma.jks`, **que se crea la primera vez y hay que respaldar**: sin ella los celulares no pueden actualizar la APK. `construir_paquete.sh` la incluye si existe en `movil/salida/`; Caddy la sirve en `/app.apk` (puertos 80 y 443). **Web:** `publicar_version.sh` la sube (con su `.sha256`) a la publicación fija «instalador» después de `apksigner verify`, y el cuerpo de la publicación lleva la huella del APK y la de su firma; `landing/sitio.js` muestra el botón solo si el archivo está en `assets` (nunca un enlace roto) y `ConnectPhonePage` muestra la huella del `/app/UndreoCol-Lector.apk.sha256` del PC, para compararlas.
  - **Modo público (Camino B):** si `UNDREOCOL_URL_PUBLICA` es `https://<un-subdominio>.undreocol.com` (sin puerto ni ruta), `GET /api/admin/emparejamiento` responde `modo: publico` y el QR es `undreocol://emparejar?u=<url>&c=<código>` **sin huella**. La app acepta solo ese dominio (`DOMINIO_PUBLICO`, fijo; un QR no puede llevarla a otro servidor) y llama `olvidar()` del plugin, que **restaura la fábrica SSL del sistema** (capturada al cargar `ConfianzaNucleo`): con la CA de oficina fijada, el certificado público se rechazaría. Una IP privada SIN huella o una dirección pública CON huella se rechazan. Pruebas: `PairingCodeTest` (30), `npm run test:unit` (lector del QR; verificado con mutaciones), `probar_confianza.sh` paso 7 y la suite N de Playwright (segundo backend en modo público sobre la misma base; el nombre `prueba.undreocol.com` lo sirve Playwright como haría el túnel).
  - **Trampas:** (1) Gradle no lee `https_proxy`; el script le pasa el proxy del entorno. (2) La APK se baja del PC sin firma de confianza previa (HTTP): Android solo exige que esté firmada; el SHA-256 está en `/app/UndreoCol-Lector.apk.sha256`. (3) Las lecturas en cola quedan en IndexedDB del origen `https://localhost` del APK, no ligadas a una IP: si se empareja el celular con **otro** acueducto con lecturas sin enviar, se enviarían al nuevo servidor. (4) `ca_archivo` (`UNDREOCOL_CA_ARCHIVO`) lo escribe `Asegurar-AjustesBase`; sin él, el servidor responde 409 al pedir el QR.
- **Camino B (parcial, ver §8.9b):** dominio propio + Cloudflare Tunnel por acueducto (`https://<acueducto>.dominio`). Así no hay certificado que instalar y se puede sincronizar desde cualquier lugar con internet (CONTINUIDAD, punto 6).

### 8.7 Página pública (landing)

- [landing/](landing/): HTML y CSS estáticos, sin dependencias salvo la fuente de Google Fonts.
  - Usa los colores del kit, con texto en `#007A55` (AA). Diseño adaptable (verificado a 390 px sin desplazamiento horizontal) y con `prefers-reduced-motion`.
  - Capturas **reales** del sistema en WebP (≈ 430 KB en total).
- Sección «Descargue UndreoCol»: dos tarjetas (Windows .exe y Android .apk). `sitio.js` llena versión, peso y huellas SHA‑256 desde `asset.digest` de la publicación «instalador»; la tarjeta Android y las huellas solo aparecen si GitHub las entrega. Comprobada con capturas a 390 px y en escritorio.
- Datos de contacto **solo** en [landing/config.js](landing/config.js): `whatsapp`, `correo` y `formspree` (ID del formulario; los mensajes llegan al correo). Un canal vacío no se muestra.
- Publicación: [.github/workflows/pagina.yml](.github/workflows/pagina.yml) despliega `landing/` en GitHub Pages en cada push que la toque. **Una vez**, en GitHub: *Settings → Pages → Source: GitHub Actions*. Dirección: `https://digita1web.github.io/Undreocol/`.
- Descarga: el botón apunta a `releases/download/instalador/UndreoCol-Instalador.exe` (publicación fija «instalador», desde 2026-11-24; antes `releases/latest/...`). Cada versión se publica en *Releases* con `UndreoCol-Instalador.exe` (nombre fijo) y su `.sha256`, que genera `construir_instalador.sh`.
- **Publicar:** `scripts/publicar_version.sh vAAAA.MM.DD [carpeta]`.
  - Crea la versión como **borrador** (o vuelve a borrador la existente), sube los dos archivos con reintentos (no vuelve a subir los idénticos), compara la huella de GitHub con la local y solo entonces publica con la etiqueta correcta (T37, T38).
  - Pide el token en pantalla y no lo guarda.
  - Última versión: **v2026.12.05-2** (`6a88409c…`). Instalador en la publicación fija «instalador»: 2026.12.05-21c5622 (`4561dc6c…`).
  - Comprobar después: `curl -L .../releases/download/instalador/UndreoCol-Instalador.exe.sha256` debe dar la misma huella que la del archivo local.
- Trampa: GitHub ofrece una plantilla «Static HTML» al activar Pages, que publica **todo** el repositorio (404 por falta de `index.html` en la raíz). No se usa; el flujo correcto es `pagina.yml`. `deploy-pages@v5` va con `upload-pages-artifact@v4`.

### 8.9 Actualizaciones automáticas (OTA)

- **Qué se publica (desde 2026-11-24):** cada **versión** (`vAAAA.MM.DD`, la «más reciente») lleva solo `UndreoCol-Actualizacion.zip` y su manifiesto (~26 MB). El **instalador** (~100 MB, casi todo PHP, Caddy, restic y VC++) vive en la publicación fija **`instalador`** y `publicar_version.sh` lo vuelve a subir **con cada versión nueva** (desde 2026-12-05, decisión del usuario: el botón de la página siempre baja la más reciente; compara con el `Commit:` del instalador publicado y no lo repite si ya es el mismo; `--sin-instalador` lo omite). La página muestra debajo del botón la versión que descarga (la lee de `releases/tags/instalador`, `infoDescarga` en `landing/config.js`); se reemplaza sin cortar la descarga (sube «-nuevo», comprueba, renombra). Un PC instalado con un instalador algo viejo se pone al día con la actualización automática. El paquete omite traducciones de fechas que no son español ni inglés, las tipografías DejaVu Serif y Mono de dompdf, y `laravel/tinker` (pasó a `require-dev`). Detalle del paquete: `UndreoCol-Actualizacion.zip` (el mismo paquete de `construir_paquete.sh`, sin PHP/Caddy/restic: si cambian de versión, `instalar.ps1 -SoloHerramientas` los descarga con su SHA-256) y `UndreoCol-Actualizacion.json`, el **manifiesto firmado** con la llave maestra (`licencia.php firmar-actualizacion`; prefijo `UNDREOCOLACT1`, distinto al de las licencias). `construir_instalador.sh` los arma y `publicar_version.sh` los sube y comprueba que el manifiesto describa ese zip. Gratis: los sirve GitHub Releases (`releases/latest/download/`).
- **Versión:** `construir_paquete.sh` escribe `be/VERSION.json` con la etiqueta y el **orden** (fecha del commit en segundos). Solo se ofrece una versión con orden **mayor**: nunca se vuelve a una vieja.
- **En el PC:** [UpdateService](be/app/Services/UpdateService.php) revisa el manifiesto cada 6 h (al abrir *Ajustes* o con la tarea), verifica la firma con `licencia.claves_publicas`, el tamaño (máx. 300 MB) y luego la huella del zip descargado. La tarea **«UndreoCol - Actualizaciones»** (cada 10 min, SYSTEM) ejecuta `scripts/actualizar-en-linea.ps1`: `undreocol:actualizacion --preparar` decide (pedido del administrador con «Actualizar ahora», o modo automático **de noche, 1:00–4:59 a. m.**, desactivado por defecto; si falló la noche anterior no se reintenta sola), descarga y verifica. Después descomprime y ejecuta el **actualizar.ps1 del paquete** (copia previa, migraciones, comprobación y vuelta atrás sola), e informa con `--terminar`. Soporte: `undreocol:actualizacion --buscar | --pedir`.
- **HTTPS en Windows:** el PHP oficial de Windows no trae certificados raíz. [HttpSalida](be/app/Support/HttpSalida.php) usa el almacén de Windows (`CURLSSLOPT_NATIVE_CA`) para el servidor de licencias y las actualizaciones; `UNDREOCOL_CERTIFICADOS` permite un PEM propio. **Probar en Windows real** (Anexo A).
- Pruebas: `UpdateTest` (10) y la prueba 3 del instalador, secciones D (OTA completa servida por HTTP, firmada con la llave real si está en el PC) y E (zip alterado después de firmar: se descarta).

### 8.9b Túnel de Cloudflare (cloudflared): acceso desde datos móviles

- **Programa:** `cloudflared` (Cloudflare, **Apache‑2.0**, compatible con R10). Versión y SHA‑256 fijos en [versiones.psd1](instalacion/windows/versiones.psd1) (`Cloudflared`: 2026.12.0, `cloudflared-windows-amd64.exe`, un solo `.exe`, no un zip). Mismo mecanismo que PHP, Caddy y restic: `construir_instalador.sh` lo baja y comprueba la huella y lo mete **dentro del `.exe`** (instala sin internet); si no estuviera, `instalar.ps1` lo descarga de GitHub y **se detiene si la huella no coincide**. Queda siempre en `herramientas\cloudflared\` (con o sin túnel) y `ACTUALIZAR` lo pone al día (si el servicio existe, lo detiene, reemplaza el programa y lo vuelve a iniciar). Actualizar la versión: cambiar `Version`, `Url` y `Sha256` (el hash sale de `https://api.github.com/repos/cloudflare/cloudflared/releases/latest`, campo `digest`, y se comprueba descargando).
- **Servicio de Windows:** `Instalar-ServicioTunel` ([comun.ps1](instalacion/windows/scripts/comun.ps1)) corre el `cloudflared service install <token>` oficial y después fija en el registro (`ImagePath`) `tunnel --no-autoupdate --protocol http2 run --token …` (**http2 siempre**: el modo por defecto usa UDP y muchas redes lo bloquean; **sin autoactualización**, para que el programa sea siempre el verificado), arranque automático retrasado y reinicio si se cae (5 s, 5 s, 30 s). Nombre del servicio: `Cloudflared`. `desinstalar.ps1` lo quita (`Quitar-ServicioTunel`); `estado.ps1` avisa si no corre.
- **Caddy:** la plantilla tiene un sitio `http://:8081` con `bind 127.0.0.1` (solo este PC, nunca la red de la oficina) que atiende cualquier nombre, para el `Host: <acueducto>.undreocol.com` que entrega cloudflared; comparte con el sitio HTTPS el *snippet* `(aplicacion)` (API, `/storage`, frontend) y **no** sirve `/ca.crt` ni `/app.apk`. `tunel_acueducto.py` apunta ahí por defecto (`--servicio http://127.0.0.1:8081`).
- **El token es un SECRETO** (lo crea `scripts/cloudflare/tunel_acueducto.py crear <acueducto> --salida archivo`). Lo entrega el técnico (decisión: la forma simple; la entrega automática por el servidor de licencias queda como mejora): `INSTALAR` sin ventanas `UndreoCol-Instalador.exe /S ... /TOKENTUNEL=<token> /URLPUBLICA=https://<acueducto>.undreocol.com` (el token pasa a PowerShell por la variable de entorno `UNDREOCOL_TOKEN_TUNEL`, no por la línea de comandos), o `-TokenTunel`/`-UrlPublica` en `instalar.ps1`, o en un PC ya instalado `TUNEL.bat` (pide la dirección y el token oculto; `scripts\tunel.ps1 -Quitar` lo quita). Se valida el formato antes de tocar nada (`Validar-TokenTunel`: Base64 de `{"a","t","s"}`; `Validar-UrlPublica`: solo `https://<un-subdominio>.undreocol.com`) y el token **nunca** se escribe en los registros ni en mensajes de error. Si el túnel falla, la instalación no se corta: el sistema queda en la red de la oficina y se reintenta con `TUNEL.bat`. Con túnel, `UNDREOCOL_URL_PUBLICA` queda en el `.env` y el QR de los lectores pasa al modo público.
- **Pruebas con herramientas de código abierto (2026-12-10):** [tunel.Tests.ps1](instalacion/pruebas/tunel.Tests.ps1) con **Pester** (Apache‑2.0; 22 pruebas: formato del token y de la dirección, y `Instalar-ServicioTunel` con un cloudflared falso y las funciones de Windows simuladas: fija http2 y `--no-autoupdate`, no toca un servicio que ya los trae, el token no aparece ni en el registro ni en los errores, avisa si no arranca). Correr: `pwsh -NoProfile -Command "Save-Module Pester -Path /ruta; $env:PSModulePath='/ruta:'+$env:PSModulePath; Invoke-Pester instalacion/pruebas/tunel.Tests.ps1 -Output Detailed"`. **PSScriptAnalyzer** (MIT) sobre los `.ps1` tocados y **shellcheck** sobre los `.sh`: sin hallazgos nuevos. Y el **cloudflared real** (Linux, 2026.12.0, huella comprobada) acepta la línea exacta del servicio, `tunnel --no-autoupdate --protocol http2 run --token …` (muestra `protocol:http2`, `no-autoupdate:true`, token enmascarado, «Initial protocol http2»); una bandera inventada sí la rechaza. Wine de este equipo es de 32 bits y no ejecuta el `.exe` de 64 bits.
- **Probado en Linux** (`prueba_https_sin_conexion.sh`): validación del token y de la dirección (buenos y 11 malos), la dirección en el `.env` y en el resumen, el token ausente de los registros, y el sitio de Caddy (responde con cualquier `Host`, no escucha en la red, no entrega `/ca.crt` ni `/app.apk`). **NO probado en Windows:** el servicio real (`service install`, el ajuste de `ImagePath`, el reinicio automático) y la conexión de verdad con Cloudflare: verlo en el Anexo A de [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md) con un PC real y un túnel real.

### 8.9c Acceso por datos móviles automático y seguridad del PC (2026-12-10)

Sustituye el reparto manual del token (§8.9b, que queda como alternativa): el servidor de licencias crea el túnel y el PC lo recibe solo. Patrón de [Coolify](https://github.com/coollabsio/coolify/pull/12157) (túnel, ruta y DNS por la API de Cloudflare con un permiso guardado en el servidor, y puertos cerrados) y de Home Assistant (la instalación recibe su dirección al iniciar sesión). Los componentes de acceso remoto de Home Assistant (`snitun`, `hass-nabucasa`) son **GPL‑3.0**: no se usan ni se copian (R10).

- **Servidor** ([servidor-licencias/src/tunel.js](servidor-licencias/src/tunel.js), migración `0005_tunel.sql`): en la ficha del acueducto, «Acceso por internet» → *Activar* (nombre, p. ej. `limonar` → `limonar.undreocol.com`), *Cambiar la llave del túnel* y *Quitar*. Crea el túnel `undreocol-<nombre>`, su ingreso (solo ese nombre → `http://127.0.0.1:8081`, lo demás 404) y el CNAME con proxy; **nunca pisa un registro DNS ajeno** (se comprueba antes de crear nada), solo toca la zona `undreocol.com` y solo borra lo que identifica como suyo. **Suspender** la cuenta corta el túnel al instante, reactivar lo recrea con llave nueva, **«Pasar a un PC nuevo»** lo cambia (el token del PC viejo deja de servir). El **token no se guarda en la base**: se pide a Cloudflare cada vez y viaja solo por `activar`/`renovar` (que ya autentican al PC) cuando el PC no tiene el de ese túnel (`tunel_id`); `latido` avisa el `tunel_id` vigente y, si no coincide, el PC renueva enseguida (cambios en ~10 min).
- **Permiso de Cloudflare:** secreto `CF_API_TOKEN` del Worker, creado con **solo** «Cuenta → Cloudflare Tunnel → Editar» y «Zona → DNS → Editar» de `undreocol.com` (`desplegar.sh`, paso 5b, explica cómo). Sin él todo funciona y el panel avisa. El token se crea en la **cuenta de Cloudflare donde está el dominio** (hoy `guardcontrol360@gmail.com`), que es distinta de la del servidor (`pragramademateo@gmail.com`): los túneles y el DNS se crean en la cuenta de la zona, que el servidor toma de la propia zona (no hay `CF_CUENTA` que desalinear); `CF_DOMINIO` en `wrangler.toml`. Límite de Cloudflare: 1.000 túneles por cuenta.
- **PC:** `LicenseOnlineService` valida lo que dice el servidor como si fuera hostil (dirección solo `https://<sub>.undreocol.com`, id UUID, token Base64) y guarda el token **cifrado** (`Crypt`) en `settings.licencia`; `php artisan undreocol:tunel` entrega a PowerShell el plan (instalar/quitar/nada). `Sincronizar-Tunel` ([comun.ps1](instalacion/windows/scripts/comun.ps1)) lo aplica al terminar `instalar.ps1` y cada 10 minutos desde `actualizar-en-linea.ps1`: instala o actualiza el servicio, deja `UNDREOCOL_URL_PUBLICA` en el `.env` (el QR pasa a modo público), o lo quita si el proveedor lo apagó. Si Windows pierde el servicio, se reinstala solo con el token guardado. El token jamás va a un registro.
- **Medidas contra ataques (de afuera hacia adentro):** (1) el PC no abre puertos: cloudflared solo sale hacia Cloudflare y **la IP del PC nunca se publica** (el DNS apunta a `<id>.cfargotunnel.com`); el firewall de Windows sigue dejando 80/443 solo a la red privada. (2) El sitio de Caddy del túnel escucha **solo en 127.0.0.1:8081**. (3) **Por internet solo pasa lo que usa el celular del lector** (el APK ya trae la app): `GET/POST` a `/api/health`, `/api/auth/{login,emparejar,me,logout,change-password}` y `/api/petugas/*`; el panel del administrador, la web, `/api/admin/*`, `/api/publik/*`, `/api/auth/recuperar`, `/storage`, `/ca.crt` y `/app.apk` dan 404, y otros métodos también. (4) Cuerpos de hasta 16 MB (413 si no). (5) Los límites de intentos de Laravel (`ingreso`, `emparejar`, 60/min) ven la IP real del visitante (`ClientIpFromCloudflare`). (6) Token de Cloudflare del servidor con permisos mínimos y solo para `undreocol.com`; token del PC que solo sirve para ese túnel (no es credencial de la cuenta). (7) cloudflared sin autoactualización y con huella fija. *Recomendado en el panel de Cloudflare (no se automatiza porque no se pudo probar):* activar «Bot Fight Mode» y una regla de límite de peticiones para `/api/auth/*` en la zona `undreocol.com`.
- **Pruebas:** `servidor-licencias/pruebas/probar.sh` (con un Cloudflare falso, [cloudflare-falso.mjs](servidor-licencias/pruebas/cloudflare-falso.mjs): 25 comprobaciones del túnel, incluidas «no pisa DNS ajeno», rotación, suspensión, token ausente de la base y de los registros), `LicenseTunnelTest` (10, PHP), `tunel.Tests.ps1` (33, Pester) y `prueba_https_sin_conexion.sh` (Caddy real: rutas permitidas y prohibidas, métodos, 413, solo en 127.0.0.1). **NO probado:** el túnel contra Cloudflare real ni el servicio en Windows real (Anexo A de [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md)).

### 8.9d Auditoría de seguridad (2026-12-10) y conexión en vivo con el panel

- **Cómo se audita:** `scripts/auditoria/auditar.sh [rapida]` (gitleaks, osv-scanner, npm/composer audit, trivy, semgrep; con `NUCLEI=` y `ZAP_SH=` también `instalacion/pruebas/auditoria_tunel.sh`: instancia real + batería de evasión `auditoria_tunel.py` + nuclei + OWASP ZAP). Hacerlo **antes de cada versión**. Resultados, hallazgos y límites: [docs/AUDITORIA-SEGURIDAD-2026-12-10.md](docs/AUDITORIA-SEGURIDAD-2026-12-10.md). Los falsos positivos y riesgos aceptados viven en `.gitleaksignore`, `.trivyignore`, `osv-scanner.toml` y en comentarios `nosemgrep` con su razón (p. ej. `ConfianzaNucleo.java`: confianza total solo para bajar `/ca.crt`, validada por la huella del QR).
- **Regla nueva:** `composer audit` y `npm audit --omit=dev` deben dar 0 **y** `osv-scanner` sin avisos nuevos; un aviso de dependencia crítico del APK obliga a reconstruir y publicar el APK. Los avisos de herramientas de compilación sin salida a producción se aceptan solo con motivo y fecha en `osv-scanner.toml`.
- **Trampas:** (1) Laravel necesita que `Authenticate::redirectTo` devuelva `null` y `Handler::shouldReturnJson` cubra `api/*`, o una petición sin `Accept: application/json` da 500 (hay `ApiJsonErrorsTest`). (2) `composer audit` conoce avisos que `osv-scanner` tarda días en tener: correr ambos. (3) ZAP «Core» no trae los complementos `automation`, `replacer`, `requester`, `reports`, `ascanrules`, `pscanrules`: instalarlos con `zap.sh -cmd -addoninstall …` en una carpeta fija (`-dir`) y usar `-port` distinto de 8080 (lo usa la instancia de prueba). (4) Una auditoría dinámica sin comprobar el informe puede engañar: verificar que ZAP realmente atacó (el registro `acceso-tunel.log` de la instancia lo muestra).
- **Aviso al panel mientras se usa el sistema:** [LatidoAlUsar](be/app/Http/Middleware/LatidoAlUsar.php) (middleware con `terminate`, después de enviar la respuesta) manda el «sigo vivo» como mucho cada `licencia.latido_uso_segundos` (240) con un tiempo máximo de 5 s, y si falla espera 10 minutos (el PC de 4 GB tiene pocos procesos PHP). `LicenseOnlineService::heartbeat()` guarda `latido_ok`, `latido_intento` y `latido_error` (sin datos de suscriptores); `undreocol:latido -v` y `ESTADO.bat` los muestran, y `actualizar-en-linea.ps1` anota los fallos en `latido.log`. El panel marca «En línea» si el último aviso tiene menos de 25 minutos. La ficha del acueducto usa el estado en vivo del Centro (no la hora guardada en D1, que solo se escribe al cambiar o cada 6 horas). Probado en `LatidoAlUsarTest` (8) y `probar.sh`.

### 8.10 Kit del técnico (USB)

- **Qué es:** una USB de trabajo del proveedor para instalar, activar, diagnosticar y reparar UndreoCol en el PC de cada acueducto. Código en [instalacion/kit/](instalacion/kit/); se arma con `scripts/preparar_kit.sh [carpeta-de-la-USB]`, que copia el instalador (comprobando su huella y avisando si no es el publicado), el kit, la guía, `autorun.inf` (solo ícono y nombre) y crea `licencias/` y `acueductos/` (las conserva al actualizar). Se niega a usar la USB de la llave maestra o una USB llamada «UNDREOCOL» (nombre de las USB de copias).
- **Programa:** `UndreoCol Kit.bat` (pide administrador) → `kit/kit.ps1` (menú de consola, PowerShell 5.1). Carga los `comun.ps1`/`copias.ps1` del sistema instalado para reutilizar las funciones probadas; `kit/kit-revisiones.ps1` tiene las revisiones y reparaciones.
  1. *Revisar antes de instalar* (solo lee): Windows 64 bits ≥ 1809, memoria, disco, puertos 80/443, red/DHCP, Control inteligente de aplicaciones, antivirus, internet y hora.
  2. *Instalar* sin ventanas: comprueba la huella del instalador del kit; licencia de `licencias/` (archivo del panel, «Licencia para instalar sin internet», por el tiempo contratado) y/o correo + contraseña (la contraseña va por `UNDREOCOL_CONTRASENA`, nunca en la línea de comandos). `instalar.ps1`: intenta activar en línea y, si no hay internet, instala la licencia del kit. Al terminar: diagnóstico, reparaciones y acta.
  3. *Licencia*: activar en línea, instalar la del kit o pedir la vigente.
  4. *Diagnosticar y reparar*: servidor (lo reinicia), dirección del PC (`cambiar-ip.ps1`), tareas programadas, firewall, red Privada, suspensión, fecha y hora (w32tm), disco, licencia, copias (hace una), base (`PRAGMA quick_check` + `undreocol:verificar`), actualizaciones (`--pedir`) y errores graves de PHP.
  5. *Acta de instalación y entrega* (HTML para imprimir, con firmas) en `acueductos/<acueducto>/`.
  6. *Conectar celulares* (abre `/admin/conectar-celular`). 7. *Recoger diagnóstico*: zip en la USB **sin** `.env`, `r2.env` ni `restic.clave`.
  - Sin menú: `kit.ps1 -Accion antes|revisar|reparar|acta|recoger|licencia [-Licencia archivo]`.
- **Pruebas:** `instalacion/pruebas/prueba_kit.sh` (prueba 3b de `probar_todo.sh`, sobre la instancia B): revisión, licencia del kit (firmada con la llave real si está en el PC), servidor caído → detectado y reparado, acta y diagnóstico sin secretos (ni la clave de copias ni `APP_KEY`). Lo propio de Windows (tareas, firewall, red, w32tm, instalación sin ventanas con `/S`) se prueba en el PC real (Anexo A).

### 8.5 Qué NO se ha probado (lista de verificación manual: Anexo A del documento)

- **Nada se ha ejecutado en Windows real.** Los `.ps1` solo se probaron en PowerShell 7 sobre Linux (el 5.1 de Windows es otro intérprete) y su sintaxis se validó con el analizador de PowerShell. Sin probar: descarga/extracción de los zip de Windows y `php.ini` generado, instalador de Visual C++, **`php-cgi` por FastCGI** (en Linux se usó `php -S` detrás de `reverse_proxy`; el `Caddyfile` de FastCGI solo se validó con `caddy validate`), tareas programadas y arranque sin sesión, regla de firewall y perfil de red, `certutil`, `icacls`, `robocopy`, búsqueda de la USB por etiqueta, `powercfg`, rutas `C:\` con espacios.
- **Cloudflare R2 real:** solo se probó el cliente S3 de restic contra `rclone serve s3` (por eso la API es compatible, pero la cuenta, el token y los permisos reales faltan).
- **Android real:** instalar la CA y abrir sin señal solo se probó en Chromium de escritorio con la CA validada por huella; en celulares reales (Android 11+, marcas distintas) falta.
- `php-cgi` en Windows atiende una petición por proceso: con 2 procesos (PC de 4 GB) las peticiones extra esperan milisegundos en la cola; no se midió la carga en un Windows real.
- **Memoria (2026-12-05, PC de 4 GB):** los ajustes de PHP que ahorran memoria van como `-d` en `servidor.ps1` (OPcache 64 MB, caché de rutas de archivos 4 MB/10 min, revisión de cambios cada 30 s), porque el `php.ini` solo se escribe al instalar y las actualizaciones no lo tocan. Caddy con `GOMEMLIMIT=96MiB`; restic con `GOGC=50` y `GOMEMLIMIT=256MiB`. `Optimizar-App` cachea configuración, **rutas**, **eventos** y vistas (`routes/web.php` usa `Route::view`, sin funciones anónimas: si se agrega una, `route:cache` falla y se borra solo con un aviso en el registro). Tampoco se probó el reintento de Caddy mientras un php‑cgi se reinicia (Anexo A).
- **Actualización automática en Windows real:** la tarea programada cada 10 minutos como SYSTEM, la descarga por HTTPS con los certificados de Windows (`CURLSSLOPT_NATIVE_CA`) y `Expand-Archive` de PowerShell 5.1.
- `Servidor-Probar` (T30) ya se ejecuta en las pruebas de Linux, pero allí corre la rama de PowerShell 7; la rama de 5.1 (`HttpWebRequest`) solo se probará en Windows.

---

## 9. Cierre de cada sesión y publicación

Lo que cada chat deja al usuario al terminar está en [CLAUDE.md](CLAUDE.md) (se lee solo al empezar). Resumen:

1. CONTINUIDAD y CHANGELOG al día, con commit.
2. Si cambió algo del instalador: `instalacion/construir_instalador.sh ~/UndreoCol-instaladores`.
3. El mensaje final termina con el bloque **«Lo que le toca»**: el comando de `git push` y, si hay instalador nuevo, el de `scripts/publicar_version.sh vAAAA.MM.DD`. Se escribe igual siempre, con la plantilla de CLAUDE.md.
4. Cuando el usuario avisa, se comprueba:
   ```bash
   git fetch origin && echo "local $(git rev-parse --short HEAD) · github $(git rev-parse --short origin/acueducto-colombia)"
   curl -s https://api.github.com/repos/digita1web/Undreocol/releases/latest | python3 -c 'import sys,json; r=json.load(sys.stdin); print(r["tag_name"], [(a["name"], a.get("digest")) for a in r["assets"]])'
   cat ~/UndreoCol-instaladores/UndreoCol-Instalador.exe.sha256      # debe ser la misma huella
   curl -sL https://github.com/digita1web/Undreocol/releases/download/instalador/UndreoCol-Instalador.exe.sha256
   sha256sum ~/UndreoCol-instaladores/UndreoCol-Actualizacion.zip     # = digest de UndreoCol-Actualizacion.zip en la versión
   ```
   La versión debe tener **4 archivos**: el instalador, su `.sha256`, `UndreoCol-Actualizacion.zip` y `UndreoCol-Actualizacion.json` (§8.9).

**`scripts/publicar_version.sh`** es seguro ante cortes:
- crea o pasa la versión a **borrador**;
- sube los archivos con 5 intentos;
- comprueba la huella SHA-256 que guarda GitHub;
- **solo entonces publica**.

Si falla, la versión queda en borrador y la página sigue bajando la anterior; basta volver a ejecutar el mismo comando. Si los archivos ya están subidos con la misma huella, no los vuelve a subir.

(T40: con una conexión inestable GitHub responde 502/408 también a las **consultas**; antes el script se caía con un error de Python. Ahora `consultar` reintenta 6 veces y, si no, deja el borrador con un mensaje claro. Ocurrió el 2026-11-23 publicando la v2026.11.23.) (T38: al pasar a borrador una versión ya publicada, GitHub le cambia la etiqueta por `untagged-…` y, al publicarla, queda con ese nombre. El script busca la versión también por su nombre, «UndreoCol AAAA.MM.DD», publica con `tag_name` explícito y borra la etiqueta `untagged-…` sobrante. Ocurrió con la v2026.11.22: la descarga funcionó, pero con el nombre equivocado.) (T37: la versión anterior del script creaba la versión publicada **antes** de subir el archivo. El 2026-11-22 una subida cortada por el proxy dejó publicada la `v2026.11.22` vacía, y el botón de descarga dio «Not Found».)
