# UndreoCol por dentro

UndreoCol es un programa para acueductos comunitarios de Colombia. Es software propietario, mío, y se usa por suscripción ([LICENSE](LICENSE), [AVISO-LEGAL.md](AVISO-LEGAL.md)).

Está hecho con Laravel 12 (PHP 8.4) y SQLite en el servidor; React 19, Vite y TypeScript en la aplicación web, que se instala en el celular y trabaja sin señal; Caddy para la conexión segura en la oficina y restic para las copias cifradas.

- Versiones: <https://github.com/digita1web/Undreocol/releases>
- Página de descarga: <https://digita1web.github.io/Undreocol/>
- Panel de licencias: <https://undreocol-licencias.undreocol-servidor-licencias.workers.dev/panel>

Aquí explico cómo está armado. Lo pendiente lo llevo en [CONTINUIDAD.md](CONTINUIDAD.md), las reglas y la forma de probar en [HARNESS.md](HARNESS.md), y la instalación en [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md).

---

## 1. Cómo se usa en una oficina

```
 PC de la oficina (Windows)                      Celulares de los lectores (Android, Chrome)
 ┌─────────────────────────────────┐             ┌────────────────────────────────────┐
 │ Caddy  https://IP  (CA propia)  │◀── Wi‑Fi ──▶│ App del lector: trabaja sin señal,  │
 │  ├─ fe/dist   (la app web)      │             │ guarda en el celular, foto del      │
 │  └─ /api → php-cgi (Laravel)    │             │ medidor con semáforo y escáner      │
 │ SQLite + fotos en datos\        │             └────────────────────────────────────┘
 │ restic → USB y Cloudflare R2    │── internet ──▶ copia cifrada en la nube (2 al día)
 └─────────────────────────────────┘
```

- Hay una instalación por acueducto, en el PC de la oficina. Los datos no salen de ahí, salvo en las copias cifradas. No hay pagos por internet.
- Lo único que está en internet es mi servidor de licencias (Cloudflare Workers con D1). Sirve para activar el PC con correo y contraseña y para renovar la licencia. Si no hay internet, el sistema sigue con la última licencia válida.
- El administrador (tesorero o junta) usa el navegador del PC. Los lectores usan el celular y sincronizan cuando llegan al Wi‑Fi de la oficina.
- La página pública (`/sitio`) muestra la red de agua, el recaudo y los gastos, sin datos personales.

## 2. Carpetas

| Carpeta | Qué hay |
|---|---|
| `be/` | El servidor Laravel: la API (`routes/api.php`), servicios, modelos, migraciones, plantillas de PDF (dompdf) y 142 pruebas en `tests/Feature` |
| `fe/` | La aplicación React: `admin/` (oficina), `petugas/` (lector), `publik/` (página pública) y `app/` (sesión, API, cola sin señal, cámara y lectura del número) |
| `instalacion/` | El instalador de Windows: el asistente NSIS (`exe/undreocol.nsi`), los scripts de PowerShell para instalar, actualizar, copiar, restaurar y desinstalar, y sus pruebas en Linux |
| `landing/` | La página pública de descarga y contacto (GitHub Pages) |
| `servidor-licencias/` | El servidor de licencias y mi panel (Cloudflare Workers con D1) |
| `scripts/` | Revisiones, pruebas en navegador, herramientas de licencias y `publicar_version.sh` |
| `undreocol_brand_kit/` | Logo, íconos y colores |
| `docs/` | La guía de instalación y documentos viejos de PAMSIMAS ([docs/README.md](docs/README.md)) |

Algunos nombres en el código siguen en indonesio porque vienen de PAMSIMAS (`petugas` es el lector, `publik` la página pública). En pantalla todo está en español.

## 3. El servidor, por áreas

| Área | Controladores (`be/app/Http/Controllers/Api`) | Servicios y apoyo |
|---|---|---|
| Entrada y cuentas | `AuthController`, `AccountRecoveryController` (recuperar la contraseña con la cuenta del acueducto), `Admin/AccountController`, `Petugas/AccountController` | Contraseña temporal que se debe cambiar (`EnsurePasswordChanged`) |
| Suscriptores y zonas | `Admin/CustomerController` (con cédula, lote y serie del medidor), `Admin/RegionController`, `Admin/OfficerController` | `Support/CustomerIdentity` |
| Registro en la calle | `Petugas/FieldRegistrationController`: suscriptor nuevo y asignación de medidor desde el celular | `FieldRegistrationService` |
| Lecturas | `Petugas/MeterReadingController` (registro, sincronización sin repetidos, fotos), `Admin/MeterReadingConflictController` | `MeterReadingService` |
| Recibos | `Admin/ReceiptController`, `Admin/PeriodController` | `ReceiptBatchService` (lotes que guardan cómo se imprimió cada recibo), `ReceiptPdfService` (1, 2 o 4 por hoja) |
| Pagos y caja | `Admin/OfficePaymentController`, `Admin/CashController`, `Admin/ExpenseController`, `Admin/DepositController` | `OfficePaymentService`, `CashLedgerService`, `ExpenseService`, `DepositService` |
| Datos personales (Ley 1581) | `Petugas/ConsentController` (autorización con firma o de palabra), `Admin/CustomerConsentController` (retirarla), `Petugas/ReceiptShareController` (constancia de recibo enviado) | `ConsentService` (sin autorización no se guarda celular ni correo), `ReceiptShareService` |
| Informes y transparencia | `Admin/ReportController`, `Publik/TransparencyController`, `Publik/ContentController`, `Admin/PublicMapController`, `Admin/ProfileController` | `MonthlyReportService` |
| Ajustes | `Admin/SettingController`: tarifa, periodo, medios de pago, formato del recibo y logo | `Support/ReceiptLayout`, `Support/PaymentMethods` |
| Licencia y actualizaciones | `Admin/LicenseController`, `Admin/UpdateController` | `LicenseService` (licencia firmada con Ed25519, se revisa sin internet y queda atada al PC), `LicenseOnlineService`, `UpdateService`; el middleware `EnsureLicenseActive` deja en solo consulta cuando vence |
| Comandos | `undreocol:activar`, `undreocol:licencia`, `undreocol:respaldo`, `undreocol:verificar`, `undreocol:actualizacion` | |

## 4. Cómo fluye el trabajo

1. **De la lectura al recibo.**
   - El lector busca al suscriptor y toma la foto del medidor. El celular sugiere el número y el lector lo confirma.
   - La lectura se guarda primero en el celular, con un identificador único.
   - Al sincronizar, el servidor la crea una sola vez. Si llega repetida se ignora; si choca con otra del mismo mes, queda para que decida el administrador.
   - Después sube la foto y el recibo del periodo queda listo.
2. **Escanear medidor.** El fontanero toma la foto con la guía en pantalla. Cada cuarto de segundo el celular mide la luz, qué tan lleno está el círculo, si hay movimiento, la nitidez y los reflejos, y pinta el círculo de rojo, amarillo o verde. En verde toma la foto solo. Luego se escribe la serie del medidor. Si no está registrada, se asigna a un suscriptor que ya existe o se registra uno nuevo con cédula, celular, manzana, lote, autorización y primera lectura, todo en una sola operación. Sin señal queda en la cola del celular.
3. **Impresión.** El administrador arma un lote. Cada recibo guarda una copia de sus datos, el formato y el logo, y se genera el PDF en hoja carta. Lo impreso no cambia aunque después se editen los ajustes.
4. **Pago en la oficina.** Solo sobre recibos impresos. Se registra el medio (Nequi, Daviplata, transferencia o efectivo) y el número de comprobante. El valor entra a la caja de ese medio, y el recargo por mora depende de la fecha en que se recibió la plata.
5. **Licencia.**
   - Yo creo la cuenta del acueducto en el panel y le entrego un correo y una contraseña temporal.
   - El acueducto los escribe en el instalador o en *Ajustes → Licencia*. El servidor devuelve una licencia firmada atada a ese PC, y el administrador queda con ese mismo correo y contraseña.
   - La licencia se renueva sola al abrir el sistema y con la copia diaria. También se puede poner una clave firmada a mano.
   - Avisa 15 días antes, da 10 días de espera y luego pasa a solo consulta. Los datos nunca se bloquean.
6. **Copias de seguridad.** Dos al día (1:00 p. m. y 4:30 p. m.), cifradas con restic. Llevan una copia segura de la base, la configuración, el certificado de la oficina y las fotos. Van a la USB `UNDREOCOL` y a Cloudflare R2. Al restaurar en un PC nuevo se conserva el certificado, así los celulares no hay que volver a configurarlos.
7. **Recibo por WhatsApp o correo.**
   - El lector pide la autorización: lee un texto corto y el suscriptor firma con el dedo, o autoriza de palabra delante de un testigo. Sin autorización no se guarda ni el celular ni el correo.
   - Con la lectura del mes, el celular arma el recibo y abre WhatsApp o el correo con el texto listo. Lo envía el celular del lector, nunca el PC.
   - Las autorizaciones y las constancias de envío viajan por la misma cola sin señal que las lecturas.
8. **Actualizaciones.** En *Ajustes → Actualizaciones* el sistema busca la versión nueva, la descarga por partes (si se corta, sigue donde iba), revisa la firma y la huella, saca una copia de seguridad y la instala. Si algo falla, vuelve solo a la versión anterior.

## 5. Dónde quedan los datos en el PC

```
C:\UndreoCol\
  app\           el programa (se reemplaza al actualizar; be\.env se conserva)
  datos\         nunca se borra: database.sqlite, storage\ (fotos, soportes, logos, PDF), caddy\ (certificado), config\, logs\
  herramientas\  php, caddy y restic (versiones y huellas en versiones.psd1)
  scripts\       los accesos del menú Inicio → UndreoCol
```

## 6. Cómo se entrega

- **Instalador:** `instalacion/construir_instalador.sh` arma `UndreoCol-Instalador.exe` (unos 100 MB, con PHP, Caddy, restic y Visual C++ verificados). Luego `scripts/publicar_version.sh vAAAA.MM.DD` sube la versión, reemplaza el instalador de la página y quita los viejos.
- **Servidor de licencias:** `servidor-licencias/desplegar.sh` lo publica en Cloudflare. Se puede repetir sin problema.
- **Página:** `landing/` se publica sola cuando cambia (`.github/workflows/pagina.yml`). Los datos de contacto están en `landing/config.js`.
- **Calidad:** en cada push, GitHub corre las pruebas del servidor, la compilación, el lint y la revisión de idioma (`.github/workflows/ci.yml`).
