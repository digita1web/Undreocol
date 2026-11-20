# Registro de cambios

Cambios relevantes de **Undrecol**. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/).

Cómo se trabaja y verifica: [HARNESS.md](HARNESS.md).

## [Sin publicar]

### Agregado
- **Pagos en la oficina** (*Facturación → Registrar pagos*): buscar suscriptor, registrar pago por Nequi, Daviplata o transferencia (efectivo opcional) con número de comprobante único por medio, fecha de recibido, nota y soporte privado. Incluye totales del mes por medio y anulación con motivo.
- **Medios de pago configurables** en Ajustes; una caja por medio (Nequi, Daviplata, Cuenta bancaria, Caja efectivo).
- Ficha del lector con lecturas del periodo, pendientes e historial de lecturas.
- Tablero: recaudado del mes, facturas por pagar y saldo de todas las cajas.
- `scripts/e2e_pago_oficina.mjs`: prueba de punta a punta del pago en la interfaz real.
- **Nombre y marca Undrecol** (creador: Mateo Castro), con logo genérico de gota de agua, favicon e íconos de la app instalable. `9bbc146`, `f5908d7`
- **Recibo editable por acueducto** en *Ajustes → Formato del recibo*: nombre, dos líneas libres (NIT, dirección), ciudad, título, nombre del cargo fijo, texto del sello, símbolo de moneda y hasta 5 notas con `{dia_vencimiento}` y `{recargo}`. Incluye vista previa en vivo. `9bbc146`
- **Logo propio del acueducto** en el recibo (PNG/JPG ≤ 1 MB), con opción de volver al genérico. `f5908d7`
- Cada recibo impreso **conserva** el formato, firmante y logo con que se imprimió. `9bbc146`, `f5908d7`
- El informe financiero (pantalla, PDF y Word) usa el nombre, NIT, ciudad y firmante del acueducto. `5424a60`
- Mensajes de validación en español (`be/lang/es/validation.php`). `c65db3b`
- Migración que pasa la moneda de las cajas a COP; es reversible. `a54d83f`
- Herramientas de verificación: `scripts/check_i18n.py` y `scripts/smoke_ui.mjs`; CI con PHP 8.4, tests, lint y chequeo de idioma. `1087bd1`
- Documentos `HARNESS.md` y `CHANGELOG.md`.
- 28 tests nuevos de backend (de 32 a 60).

### Cambiado
- **El lector solo registra lecturas**: se retiran sus pantallas de Cobros y Entregas; al guardar una lectura pasa al siguiente suscriptor pendiente. Se elimina "Verificar entregas" del menú (queda solo como historial).
- Ayudas y pregunta frecuente pública: el pago se hace en la oficina; el lector no recibe dinero.
- Migración `office_payments`: medio de pago, tipo de caja y estado del pago pasan de `enum` a texto; nuevas columnas `reference` y `registered_by`; la caja QRIS heredada se elimina solo si no tiene historial.
- **Toda la interfaz en español** (administración, lector, sitio público), con moneda en pesos (`$ 12.500`), fechas `es-CO`, zona horaria `America/Bogota` y meses en español. `5424a60` … `1087bd1`
- Mensajes del backend, registros de auditoría y correo de recuperación de contraseña en español. `c65db3b`
- Rutas en español: `/sitio`, `/admin/...`, `/lector/...`. `5424a60`
- Términos: suscriptor, lector, entrega, recibo, caja, sector/zona/manzana/barrio. Los códigos internos de BD/API no cambian; se traducen al mostrarse.
- Códigos visibles: recibos `REC-`, suscriptores `SUS-` (continúa la numeración de `PAM-`), lectores `LEC-`. `f5908d7`, `1087bd1`
- Instalación real (`SEED_DEMO_DATA=false`): solo el administrador, sin zonas, cajas en COP y textos públicos genéricos. `a54d83f`
- Configuración por defecto: SQLite, sin Reverb, `VITE_USE_MOCK_API=false`, PHP `^8.4`. `9bbc146`
- Normalizador de WhatsApp para Colombia (+57). `46955d2`
- README nuevo en español; el original pasa a `docs/legacy/`. `9bbc146`

### Corregido
- Una **cuenta desactivada no cerraba sesión** (se comparaba el texto del error), y un error 5xx sí la cerraba. Ahora usa un tipo de error (`SessionInvalidError`). `5424a60`
- Los ajustes del seeder de instalación se guardaban **doblemente codificados** y el sistema ignoraba sus valores sin avisar. `a54d83f`
- WhatsApp convertía números `0…` al indicativo de Indonesia (`62`) en tres lugares. `46955d2`
- El correo de recuperación insertaba nombre y código sin escapar. `c65db3b`
- La ayuda decía 4 recibos por hoja; son 3. `a2dff0d`
- Códigos de estado que se mostraban crudos (medio de pago, género, estado en el detalle del lector), tarifa mostrada como `3000,00` y mensaje de zona con el código interno `dusun`. `1087bd1`

### Eliminado
- Datos personales de la desarrolladora original en la pantalla de ayuda. `a2dff0d`
- Contenido de Tanjungsari (Indonesia): mapa real de la red, zonas, directivos ficticios, teléfonos y membrete del gobierno local. `46955d2`, `a54d83f`
- Lector ficticio con contraseña conocida en la instalación real. `a54d83f`
- Código y recursos sin uso: `AdminUtilityPages.tsx`, 6 páginas o componentes públicos huérfanos e imágenes con la marca anterior. `9bbc146`, `f5908d7`, `46955d2`

### Seguridad
- `logo_path` solo lo asigna el servidor; rutas manipuladas caen al logo genérico. No se aceptan SVG. `f5908d7`
- Ya no se crea una cuenta de lector con contraseña conocida al instalar. `a54d83f`

### Pendiente
Ver [HARNESS.md §7](HARNESS.md#7-pendientes-conocidos).
