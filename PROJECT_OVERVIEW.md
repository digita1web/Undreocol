# UndreoCol — mapa técnico del sistema

> Sistema para acueductos comunitarios de Colombia. **Software propietario de Mateo Castro**, de uso por suscripción ([LICENSE](LICENSE), [AVISO-LEGAL.md](AVISO-LEGAL.md)).
> **Stack:** Laravel 12 (PHP 8.4) + SQLite · React 19 + Vite 8 + TypeScript (app instalable con service worker) · Caddy (HTTPS local) · restic (copias cifradas).
> **Última versión publicada:** v2026.11.29-2 (actualización automática; el instalador de la página es el 2026.11.24, la instalación base no cambió desde entonces) ([Releases](https://github.com/digita1web/Undreocol/releases)) · **Página:** <https://digita1web.github.io/Undreocol/> · **Panel de licencias:** <https://undreocol-licencias.undreocol-servidor-licencias.workers.dev/panel>

Este documento explica **cómo está armado** el sistema. Para el estado y lo pendiente: [CONTINUIDAD.md](CONTINUIDAD.md). Para cómo se trabaja, las reglas y las trampas: [HARNESS.md](HARNESS.md). Para la instalación: [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md).

---

## 1. Cómo se usa (en una oficina)

```
 PC de la oficina (Windows)                      Celulares de los lectores (Android, Chrome)
 ┌─────────────────────────────────┐             ┌────────────────────────────────────┐
 │ Caddy  https://IP  (CA propia)  │◀── Wi‑Fi ──▶│ App del lector (PWA, funciona       │
 │  ├─ fe/dist   (la app web)      │             │ sin señal: cola en IndexedDB, foto  │
 │  └─ /api → php-cgi ×4 (Laravel) │             │ del medidor y OCR en el celular)    │
 │ SQLite (WAL) + fotos en datos\  │             └────────────────────────────────────┘
 │ restic → USB y Cloudflare R2    │── internet ──▶ copia cifrada en la nube (2 al día)
 └─────────────────────────────────┘
```

- **Una instalación por acueducto**, en el PC de la oficina. Los datos del acueducto nunca salen de ese PC (salvo sus copias cifradas). No hay pagos en línea.
- El único servicio en internet es el **servidor de licencias** del proveedor (Cloudflare Workers + D1): activa el PC con correo y contraseña y renueva la licencia. Sin internet, el sistema sigue funcionando con la última licencia válida.
- El **administrador** (tesorero o junta) usa el navegador del PC. Los **lectores** usan el celular y sincronizan al llegar al Wi‑Fi de la oficina.
- Un **sitio público** (`/sitio`) muestra a los usuarios la red de agua, el recaudo y los gastos.

## 2. Carpetas

| Carpeta | Qué hay |
|---|---|
| `be/` | Backend Laravel 12: API (`routes/api.php`), servicios, modelos, migraciones (SQLite), plantillas PDF (dompdf) y pruebas (`tests/Feature`, 134 pruebas) |
| `fe/` | Frontend React: módulos `admin/` (oficina), `petugas/` (lector), `publik/` (sitio público) y `app/` (sesión, API, cola sin conexión, OCR) |
| `instalacion/` | Instalador de Windows: `exe/undreocol.nsi` (asistente NSIS), `windows/scripts/*.ps1` (instalar, actualizar, copias, restaurar, desinstalar), `pruebas/` (las mismas en Linux) |
| `landing/` | Página pública de descarga y contacto (GitHub Pages) |
| `servidor-licencias/` | Servidor de licencias y panel del proveedor (Cloudflare Workers + D1): `src/`, `migrations/`, `desplegar.sh`, `crear-admin.mjs` y `pruebas/probar.sh` |
| `scripts/` | Verificaciones (`check_i18n.py`, pruebas en navegador), `licencias/` (herramientas del proveedor) y `publicar_version.sh` |
| `undreocol_brand_kit/` | Logo, íconos y colores de la marca |
| `docs/` | Guía de instalación y documentos históricos de PAMSIMAS ([docs/README.md](docs/README.md)) |

## 3. Módulos del backend

| Área | Controladores (`be/app/Http/Controllers/Api`) | Servicios (`be/app/Services`) |
|---|---|---|
| Sesión y cuentas | `AuthController`, `AccountRecoveryController` («¿Olvidó su contraseña?» con la cuenta del acueducto), `Admin/AccountController`, `Petugas/AccountController` (`OtpController` queda sin uso: los PC no envían correo) | Contraseña temporal obligatoria de cambiar (`EnsurePasswordChanged`, 423) |
| Suscriptores y zonas | `Admin/CustomerController`, `Admin/RegionController`, `Admin/OfficerController` | — |
| Lecturas | `Petugas/MeterReadingController` (registro, **sincronización** idempotente, fotos), `Admin/MeterReadingConflictController` | `MeterReadingService` |
| Facturas | `Admin/ReceiptController`, `Admin/PeriodController` | `ReceiptBatchService` (lotes, instantánea congelada), `ReceiptPdfService` (V1 o V2, 1/2/4 por hoja) |
| Pagos y caja | `Admin/OfficePaymentController`, `Admin/CashController`, `Admin/ExpenseController`, `Admin/DepositController` | `OfficePaymentService`, `CashLedgerService`, `ExpenseService`, `DepositService` |
| Contacto y recibos (Ley 1581) | `Petugas/ConsentController` (autorización con firma o de palabra), `Admin/CustomerConsentController` (retirar), `Petugas/ReceiptShareController` (constancia de recibo enviado) | `ConsentService` (celular/correo solo con autorización), `ReceiptShareService` (destino enmascarado) |
| Informes y transparencia | `Admin/ReportController`, `Publik/TransparencyController`, `Publik/ContentController`, `Admin/PublicMapController`, `Admin/ProfileController` | `MonthlyReportService` |
| Ajustes | `Admin/SettingController` (tarifa, periodo, medios de pago, formato de la factura, logo) | `Support/ReceiptLayout`, `Support/PaymentMethods` |
| Licencia | `Admin/LicenseController` (estado, clave, activar, renovar) | `LicenseService` (Ed25519, sin internet, atada al PC) + `LicenseOnlineService` (activar y renovar con el servidor) + middleware `EnsureLicenseActive` (402 = solo consulta) |
| Comandos | `undreocol:activar`, `undreocol:licencia [--renovar]`, `undreocol:respaldo` (VACUUM INTO + integridad), `undreocol:verificar` | — |

## 4. Flujos principales

1. **Lectura → factura.**
   - El lector elige el suscriptor y toma la **foto** del medidor. El OCR sugiere el número y el lector lo confirma.
   - La lectura queda en la **cola del celular** con un UUID.
   - Al sincronizar, el servidor crea la lectura **una sola vez**: los duplicados se ignoran y los conflictos se guardan para que el administrador decida.
   - Después sube la foto, y la factura del periodo queda lista.
2. **Impresión.** El administrador prepara un lote. Cada factura guarda una **instantánea** de los datos, el formato y el logo, y se genera el PDF (1, 2 o 4 por hoja carta). Lo impreso **no cambia** aunque luego se editen los Ajustes.
3. **Pago en la oficina.** Solo sobre facturas impresas. Se paga por Nequi, Daviplata, transferencia o efectivo, con número de comprobante. El valor entra a la caja de ese medio; el recargo por mora depende de la fecha de recibido.
4. **Licencia.**
   - El proveedor crea la cuenta del acueducto en su **panel de licencias** y le entrega un correo y una contraseña temporal.
   - El acueducto los escribe en el instalador o en *Ajustes → Licencia*: el servidor devuelve una licencia firmada (Ed25519) **atada a ese PC**, y el administrador queda con ese correo y esa contraseña.
   - Se renueva sola (al abrir el sistema y en la copia diaria). Opción manual: clave firmada con el gestor de licencias («Tengo una clave»).
   - Aviso 15 días antes, 10 días de gracia y luego **solo consulta**. Los datos nunca se bloquean.
5. **Copias de seguridad.**
   - Dos veces al día (1:00 p. m. y 4:30 p. m.), con `restic` cifrado.
   - Incluyen una copia consistente de la base, el `.env`, la CA de Caddy y las fotos.
   - Se guardan en la USB `UNDREOCOL` y en Cloudflare R2. La restauración en un PC nuevo conserva el certificado de los celulares.

6. **Recibo por WhatsApp o correo.**
   - El lector pide la **autorización de datos** al suscriptor: lee un texto corto, el suscriptor firma con el dedo (o de palabra con testigo) y se guarda su celular o correo. Sin autorización no se guarda ninguno de los dos.
   - Con la lectura del mes, el celular arma el recibo (valor del servidor; sin señal, la misma fórmula con aviso) y abre **WhatsApp (`wa.me`) o el correo** con el texto listo. Lo envía la app del lector, nunca el PC de la oficina.
   - Autorizaciones y constancias de envío viajan por la **misma cola sin señal** que las lecturas (UUID, sin duplicados).

## 5. Datos en el PC de la oficina

```
C:\UndreoCol\
  app\           programa (se reemplaza al actualizar; be\.env se conserva)
  datos\         NUNCA se borra: database.sqlite (WAL) · storage\ (fotos, soportes, logos, PDF) · caddy\ (CA) · config\ · logs\
  herramientas\  php · caddy · restic (versiones y SHA-256 en versiones.psd1)
  scripts\ *.bat accesos del menú Inicio → UndreoCol
```

## 6. Entrega

- **Instalador:** `instalacion/construir_instalador.sh` arma `UndreoCol-Instalador.exe`, de unos 100 MB, con PHP, Caddy, restic y VC++ verificados. Después, `scripts/publicar_version.sh vAAAA.MM.DD` lo publica en Releases.
- **Servidor de licencias:** `servidor-licencias/desplegar.sh` lo publica en Cloudflare (se puede repetir).
- **Página:** `landing/` se publica sola con `.github/workflows/pagina.yml`. Los datos de contacto están en `landing/config.js`.
- **Calidad:** `.github/workflows/ci.yml` corre las pruebas del backend, la compilación, el lint y la revisión de idioma en cada push.
