> [!CAUTION]
> **SOFTWARE PROPIETARIO — USO PROHIBIDO SIN AUTORIZACIÓN.** © 2026 Mateo Castro. Todos los derechos reservados.
> Este código es público **solo para consulta**. **No** es libre ni de código abierto. Está prohibido usarlo, copiarlo, instalarlo, distribuirlo, modificarlo o crear obras derivadas sin autorización escrita de Mateo Castro. El uso no autorizado puede tener consecuencias civiles y penales (derecho de autor, Colombia). Lea el [AVISO LEGAL](AVISO-LEGAL.md) y la [licencia](LICENSE).

<p align="center">
  <img src="undreocol_brand_kit/logo/logo.svg" alt="Logo de UndreoCol" width="120">
</p>

<h1 align="center">UndreoCol</h1>

<p align="center">
  Sistema para <strong>acueductos comunitarios de Colombia</strong>: suscriptores, lectura de medidores, recibos, pagos en la oficina, caja y reportes.
</p>

UndreoCol está pensado para el acueducto de un barrio o una vereda. Se instala **una vez por acueducto**, en un PC Windows de la oficina, con su propia base de datos SQLite y sin Docker. La interfaz está en español, los valores en pesos colombianos (COP) y la hora es la de Colombia (`America/Bogota`). No es un servicio en la nube: los datos quedan en el PC del acueducto y en sus copias de seguridad.

**Software propietario de Mateo Castro.** Para usarlo, el acueducto contrata una **suscripción** y recibe un **correo y una contraseña** para activar su PC. Comuníquese con Mateo Castro para contratarla.

---

## Qué hace

- **Factura editable con logo:** logo, nombre, NIT, teléfono, correo, página web, **color**, notas y firmante se cambian en *Ajustes → Formato del recibo*. PDF en hoja carta con **1, 2 o 4 facturas por hoja**, a elegir. Cada factura impresa conserva el formato con que se imprimió.
- **Tarifa sencilla:** `total = consumo (m³) × valor del m³ + cargo fijo`. El cargo fijo tiene nombre editable (por defecto *Mantenimiento alcantarillado*, $ 5.000) y hay un recargo por mora configurable. No maneja estratos ni subsidios.
- **Pagos solo en la oficina:** el administrador los registra en *Facturación → Registrar pagos*, por Nequi, Daviplata o transferencia (efectivo opcional), con número de comprobante. No hay pagos en línea y el lector no recibe dinero.
- **App del lector que funciona sin señal:** el lector descarga su ruta con señal, registra lecturas en el barrio sin cobertura y estas se envían solas al volver la conexión (por ejemplo, con el Wi‑Fi de la oficina). Reenviar nunca duplica una lectura.
- **Recibo por WhatsApp o correo:** el suscriptor autoriza el uso de sus datos con su firma en el celular del lector (Ley 1581) y desde ahí el lector le envía el recibo del mes por WhatsApp o correo, también sin señal. Cada envío queda registrado.
- **Foto obligatoria del medidor y OCR en el celular:** sin foto no se guarda la lectura. El OCR (Tesseract.js, sin conexión) **solo sugiere** el número; el lector siempre lo confirma o lo escribe.
- **Conflictos que revisa el administrador:** si ya existe una lectura del suscriptor en ese mes, no se sobrescribe; el administrador decide en *Facturación → Conflictos de lecturas*, y puede ver la foto.
- **Instalador para Windows:** HTTPS en la red local con certificado propio, arranque automático al encender el PC, copias de seguridad **cifradas** a una memoria USB y a Cloudflare R2 dos veces al día (1:00 p. m. y 4:30 p. m.), restauración en un PC nuevo y actualización sin perder datos.
- **Sitio público de transparencia** (`/sitio`): información del acueducto, transparencia, red de agua, historial de fallas, reclamos y preguntas frecuentes.
- **Licencia por suscripción:** el PC se activa con el correo y la contraseña del acueducto (servidor de licencias en línea del proveedor) y se renueva solo; la licencia firmada se valida sin internet y queda atada a ese PC. Avisa 15 días antes de vencer y da 10 días de gracia; después queda en **solo consulta** (se puede ver e imprimir, no registrar). Los datos nunca se borran ni se bloquean.
- **Seguridad básica:** sin contraseñas por defecto; el administrador y los lectores deben cambiar la contraseña temporal al primer ingreso.

## Estado actual

| Parte | Estado |
|---|---|
| Interfaz en español, recibo editable, logo, pesos (COP) | ✅ Hecho |
| Pagos en la oficina y lector solo de lecturas | ✅ Hecho |
| Lectura sin conexión, sincronización sin duplicados y conflictos | ✅ Hecho (probado con la red cortada en un navegador real) |
| Autorización de datos y recibo por WhatsApp o correo desde el celular | ✅ Hecho (probado en navegador, con y sin red). Falta probarlo en celulares Android reales |
| Foto obligatoria y OCR en el celular | ✅ Hecho. **Falta medir la precisión** con fotos reales de medidores en campo |
| Instalador de Windows, HTTPS local, copias, restauración y actualización | 🟡 **Hecho y probado en Linux.** En Windows: se instaló en una máquina virtual con Windows 10 (2026-11-28) y un PC con Windows 11 lo bloqueó el Control Inteligente de Aplicaciones (falta la firma digital). **Falta la lista completa en un PC real, celulares Android reales y una cuenta real de Cloudflare R2** |
| Cloudflare Tunnel (sincronizar desde cualquier lugar) | ⏳ Opcional, cuando haya presupuesto |
| Medidores digitales | ⏳ Futuro |

> ⚠️ **Antes de usarlo con datos reales** hay que completar la lista de verificación manual en el PC Windows y en al menos dos celulares Android ([Anexo A de la guía de instalación](docs/INSTALACION-WINDOWS.md#anexo-a--lista-de-verificación-manual-para-quien-instala-en-el-pc-real)). Los scripts de Windows solo se han ejecutado con PowerShell 7 sobre Linux.

El estado detallado, los pendientes y la hoja de ruta están en [CONTINUIDAD.md](CONTINUIDAD.md) (secciones 2 y 5).

## Instalación para un acueducto

Descargue **`UndreoCol-Instalador.exe`** desde la página **<https://digita1web.github.io/Undreocol/>** (o desde *Releases*), haga doble clic y siga el asistente, como cualquier programa. Necesita el correo y la contraseña de su acueducto. La guía paso a paso, escrita para el encargado del acueducto, está en **[docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md)**.

Requisitos mínimos:

| Necesita | Detalle |
|---|---|
| PC de la oficina | Windows 10 u 11 de 64 bits, 4 GB de memoria o más, 5 GB libres; encendido durante la jornada. Mejor un PC solo para el acueducto. |
| Wi‑Fi de la oficina | El PC y los celulares de los lectores en la misma red (el PC, mejor por cable). |
| Internet en el PC | Solo para instalar y para la copia a internet. |
| Celulares de los lectores | Android, con Chrome. |
| Memoria USB | De 8 GB o más, solo para las copias. |
| Cuenta de Cloudflare | Gratis; para la copia a internet (R2). |
| Acceso al router | Para reservar la dirección (IP) del PC. |
| Papel y esfero | Para la hoja de claves, que se guarda bajo llave. |

## Para desarrolladores

### Estructura

| Carpeta | Contenido |
|---|---|
| [`be/`](be/) | Backend: Laravel 12 + PHP 8.4, base SQLite |
| [`fe/`](fe/) | Frontend: React + Vite + TypeScript (app instalable con service worker) |
| [`instalacion/`](instalacion/) | Instalador de Windows: `.exe` (NSIS, `construir_instalador.sh`), scripts de PowerShell, plantillas, `versiones.psd1` y pruebas en Linux |
| [`landing/`](landing/) | Página pública (GitHub Pages): descarga y contacto |
| [`scripts/`](scripts/) | Verificaciones: `check_i18n.py`, prueba de humo y pruebas de punta a punta en navegador |
| [`undreocol_brand_kit/`](undreocol_brand_kit/) | Logo, íconos y colores de la marca |

### Entorno

PHP 8.4 con `pdo_sqlite`, `sqlite3`, `gd` y `mbstring`; Composer 2.x; Node.js 22. Detalles en [HARNESS.md §1](HARNESS.md#1-entorno-de-desarrollo).

Primer arranque:

```bash
cd be && cp .env.example .env && php artisan key:generate
touch database/database.sqlite && php artisan migrate --seed
cd ../fe && cp .env.example .env && npm ci
```

En `fe/.env` deje `VITE_USE_MOCK_API=false` y `VITE_REVERB_APP_KEY` **vacío** (no se usa Reverb).

### Levantarlo en desarrollo

Use `php -S` desde `be/public`, **no** `php artisan serve` (no pasa variables como `DB_DATABASE`; trampa T1 de HARNESS). Estos son los comandos de [HARNESS.md §3](HARNESS.md#3-prueba-de-humo-en-navegador):

```bash
# 1. Base limpia con el seeder de instalación real
DB=/tmp/undreocol-smoke.sqlite; rm -f $DB; touch $DB
cd be
DB_CONNECTION=sqlite DB_DATABASE=$DB INITIAL_ADMIN_PASSWORD=Prueba-2026 php artisan migrate --seed --force

# 2. Backend: desde be/public y con php -S
cd public && DB_CONNECTION=sqlite DB_DATABASE=$DB BROADCAST_CONNECTION=log LICENCIA_EXIGIR=false \
  php -S 127.0.0.1:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php

# 3. Frontend (otra terminal)
cd fe && VITE_REVERB_APP_KEY= npx vite --host 127.0.0.1 --port 5173
```

No hay contraseñas por defecto: el administrador inicial usa `INITIAL_ADMIN_PASSWORD` o, si está vacía o es débil, se genera una aleatoria que se muestra una sola vez en la consola.

### Puertas de calidad (antes de cada commit)

| # | Comando | Qué garantiza |
|---|---|---|
| 1 | `cd be && php artisan test` | Backend: 107 tests (SQLite en memoria) |
| 2 | `cd fe && npm run build && npm run lint` | Tipos TypeScript y compilación; el lint no debe sumar avisos nuevos |
| 3 | `python3 scripts/check_i18n.py` | Ningún texto visible en indonesio (debe dar 0) |
| 4 | Prueba de humo en navegador ([HARNESS.md §3](HARNESS.md#3-prueba-de-humo-en-navegador)) | Obligatoria si el cambio toca pantallas; revise las capturas |

El CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) ejecuta las tres primeras. Las pruebas de punta a punta (pago en oficina y lectura sin conexión) y las del instalador en Linux (`instalacion/pruebas/probar_todo.sh`) se describen en [HARNESS.md §3 y §8.4](HARNESS.md#84-pruebas-en-linux-los-mismos-scripts-de-powershell-con-powershell-7). Allí están también las reglas del proyecto y las trampas conocidas.

### Publicar una versión nueva

```bash
instalacion/construir_instalador.sh ~/UndreoCol-instaladores   # arma UndreoCol-Instalador.exe (~100 MB)
scripts/publicar_version.sh v2026.12.15                         # lo publica en Releases (pide el token de GitHub)
```

La página pública descarga siempre la versión más reciente. Las cuentas de cada acueducto se crean y renuevan en el **panel de licencias en línea** (`servidor-licencias/`, Cloudflare); el gestor de licencias local (`scripts/licencias/gestor-licencias.sh`) sigue sirviendo para emitir claves a mano.

## Documentos del proyecto

- [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md): mapa técnico del sistema (módulos, flujos, datos).
- [CONTINUIDAD.md](CONTINUIDAD.md): estado actual, hoja de ruta, pendientes y cómo retomar el trabajo (léalo primero).
- [HARNESS.md](HARNESS.md): entorno, puertas de calidad, reglas del proyecto, trampas conocidas y detalles técnicos del instalador.
- [CHANGELOG.md](CHANGELOG.md): registro de cambios.
- [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md): guía de instalación en el PC de la oficina, copias, restauración, actualización y lista de verificación manual.

## Licencia y créditos

© 2026 **Mateo Castro**. Todos los derechos reservados. UndreoCol es **software propietario**: su uso requiere una suscripción vigente y una licencia emitida por Mateo Castro; está prohibido copiarlo, distribuirlo o modificarlo sin autorización escrita ([LICENSE](LICENSE)).

**Componentes de terceros:** UndreoCol se construyó a partir de [PAMSIMAS](https://github.com/luminariadev/pamsimas) (© 2026 Rizkia Nuari Fujiana, luminariadev), bajo licencia MIT, cuyo aviso se conserva. Las bibliotecas que generan los PDF (dompdf) son LGPL, y el usuario conserva sus derechos sobre ellas. Todo el detalle está en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). El README original de PAMSIMAS está en [docs/legacy/README-PAMSIMAS.md](docs/legacy/README-PAMSIMAS.md).

Programas de terceros que usa el sistema, cada uno con su propia licencia:

| Herramienta | Uso | Licencia |
|---|---|---|
| [Tesseract.js](https://github.com/naptha/tesseract.js) | OCR en el celular del lector | Apache-2.0 |
| [Caddy](https://caddyserver.com) | Servidor web y HTTPS local (lo descarga el instalador) | Apache-2.0 |
| [restic](https://restic.net) | Copias de seguridad cifradas (lo descarga el instalador) | BSD-2-Clause |
| [PHP](https://www.php.net) | Intérprete del backend (lo descarga el instalador) | PHP License 3.01 |

Las versiones exactas y sus huellas SHA-256 están en [instalacion/windows/versiones.psd1](instalacion/windows/versiones.psd1).
