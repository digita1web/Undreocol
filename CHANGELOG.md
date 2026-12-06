# Registro de cambios

Cambios relevantes de **UndreoCol**. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/); versiones según [SemVer](https://semver.org/lang/es/).

Cómo se trabaja y verifica: [HARNESS.md](HARNESS.md).

## [Sin publicar]

### Corregido
- **Página de descarga:** debajo del botón ahora sale la versión completa (ej.: «Versión 2026.12.05-4»), no solo la fecha, que era igual para todas las versiones del mismo día. `publicar_version.sh` anota «Publicación: vAAAA.MM.DD-N» en el instalador y, si se publica otra etiqueta con el mismo instalador, actualiza ese texto.
- **Ya no se pueden bajar instaladores viejos:** 6 versiones de noviembre (v2026.11.21 a v2026.11.24) todavía tenían su instalador adjunto en «ver todas las versiones». `publicar_version.sh` ahora los quita al final de cada publicación (y `--solo-limpiar` lo hace sin publicar) y comprueba que solo quede el de la publicación «instalador». Los paquetes de actualización no se tocan.

## [2026.12.05-4] — 2026-12-06

### Agregado
- **Medidor y suscriptores nuevos desde la app del lector («Escanear»):** el fontanero toma la foto del medidor y escribe la **serie** impresa (ej.: 26 012680).
  - Si ya está registrada, se abre la lectura de ese suscriptor.
  - Si no: la asigna a un suscriptor que ya existía (así se registran los medidores de los suscriptores actuales; cambiar un medidor pide confirmar) o **registra un suscriptor nuevo**: nombre completo, **cédula**, celular WhatsApp, manzana y barrio, lote, fecha de fabricación, autorización de datos con firma o testigo y la primera lectura con foto. Queda activo de inmediato.
  - Funciona **sin señal** (se envía solo después, sin duplicarse). Cédula y serie no se repiten: si ya existen, dice de quién son. Si la serie difiere en un solo número de otra ya registrada, la app pregunta antes de registrar.
  - **Cámara con semáforo:** al acercar el celular, el círculo guía se pone **rojo, amarillo o verde** y dice qué corregir (muy oscuro → linterna, acérquese, quédese quieto, borroso, reflejo, demasiada luz). En verde, a más o menos 1 segundo, **la foto se toma sola** y el celular vibra; se puede apagar («Foto automática en verde») y el botón manual sirve siempre. La guía se ajusta al tamaño de la pantalla, hay linterna si el celular la tiene y, si el navegador no deja usar la cámara dentro de la app, se abre la cámara normal del celular.
  - La **manzana se escribe** (con sugerencias de las manzanas de la ruta) en vez de elegirla de una lista, y la pantalla trae una guía de pasos para usarla.
  - La lectura automática de la serie se probó con fotos reales y **se descartó por ahora**: en el navegador sugirió un dígito equivocado que pasaba todas las verificaciones. La serie la escribe el fontanero.
- **Serie del medidor en el detalle del suscriptor:** en la oficina (con fecha de fabricación, lote, cédula y celular WhatsApp) y en la app del lector (serie y lote; si no tiene, «Sin registrar (use Escanear)»).
- **Suscriptores en la oficina:** cédula **obligatoria** para los nuevos, lote, serie y fecha de fabricación del medidor, celular WhatsApp y correo con la casilla «el suscriptor autorizó» (queda la constancia de autorización en oficina). Búsqueda por cédula o serie. La cédula nunca va al celular del lector, a la página pública ni al recibo.
- **Actualizar desde el sistema, con avance:** en *Ajustes → Actualizaciones*, «Buscar ahora» y luego **«Descargar versión nueva»** con barra (porcentaje, MB, velocidad y tiempo restante). Baja en pedazos: si se corta el internet o se cierra la ventana, **sigue donde iba**; al terminar comprueba la firma y la huella. Luego **«Instalar ahora»** (confirmación dentro de la tarjeta) arranca la instalación **al momento** (antes esperaba hasta 10 minutos) y muestra cada etapa hasta **«¡Listo!»**, con copia de seguridad antes y vuelta atrás sola si algo falla.
- **Prueba de carga con usuarios simulados** (`scripts/carga_usuarios.mjs`): lectores y administradores trabajando a la vez sobre 2 procesos PHP, y cuadre de los datos directo en la base.

### Seguridad
- Librerías al día: Laravel 12.75 y Symfony 7.4.24/25 (7 avisos conocidos, entre ellos 2 de bloqueo del servicio con peticiones armadas) y DOMPurify 3.5.1 (aviso alto). `composer audit` y `npm audit`: 0 avisos.
- Se quitaron las rutas públicas `/auth/otp/*` (cambio de contraseña por código de correo): no se usaban, porque los PC no envían correo, y eran una puerta abierta de más.
- Prueba fija de que la página pública **nunca** expone nombres, direcciones, códigos, celulares ni correos de suscriptores, ni con un token de administrador.

### Corregido
- **Dos cajeros cobrando a la vez:** algunos pagos fallaban con «database is locked» (y uno quedó guardado aunque la pantalla mostró error, lo que invitaba a cobrarlo dos veces). Las transacciones de SQLite ahora toman el turno de escritura al empezar (IMMEDIATE) y esperan hasta 15 s en vez de fallar. Con la prueba de carga: 60 de 60 pagos, 0 errores.
- **Fotos y archivos subidos rotos en Windows:** las fotos de lectores y de la junta, la imagen del mapa y los soportes se sirven en `/storage/...`, y el servidor del PC no tenía esa ruta. Ahora Caddy los entrega (sin listar la carpeta).
- Los errores normales del usuario (comprobante repetido, fuera de zona) ya no llenan el registro como si fueran fallas del sistema.
- **Pantalla de entrada:** si el celular no llega al PC de la oficina ya no muestra «Failed to fetch» (en inglés): dice que no hay conexión con el PC y qué revisar (Wi‑Fi de la oficina, PC encendido, certificado instalado). Y solo dice «contraseña incorrecta» cuando de verdad lo es; demasiados intentos o un error del servidor se dicen tal cual.

## [2026.12.05-2] — 2026-12-05

### Cambiado
- **Menos memoria y menos procesador para PC de 4 GB** (medido con Lighthouse de Google, procesador 4× más lento):
  - **Modo liviano automático** en equipos con 4 GB o menos (o 2 núcleos, o «reducir animaciones» de Windows): sin animaciones, transiciones ni desenfoques de vidrio. La página pública pasó de **6,1 s a 0,4 s** de navegador bloqueado y el panel del administrador de unos 0,55 s a 0,34–0,51 s. Todo se ve igual, solo deja de moverse.
  - La foto de portada pasó de **3 MB a 195 KB** (el navegador ya no descomprime una imagen de 2808 px).
  - El servidor deja **2 procesos PHP** en un PC de 4 GB (antes siempre 4; 3 hasta 9 GB, 4 con más), OPcache de 64 MB (antes 128), caché de archivos de PHP (más rápido en discos lentos), límite de memoria para Caddy y para las copias de seguridad (restic), y Laravel guarda en caché rutas y eventos. Llega a los PC ya instalados con la actualización normal.
- **El botón de descarga de la página siempre baja la versión más reciente:** `publicar_version.sh` sube el instalador con cada versión (antes solo cuando cambiaba la instalación) y la página muestra debajo del botón «Versión AAAA.MM.DD · fecha · tamaño».

### Corregido
- **Sincronización del celular:** lo que se guardaba mientras otra sincronización estaba en curso (una segunda lectura seguida, una constancia de recibo) esperaba hasta la sincronización automática de cada minuto. Ahora sale apenas termina la que estaba corriendo.

## [2026.12.05] — 2026-12-05

### Corregido
- **Lectores: ahora se ve por qué no se guardó un lector.** Los errores del servidor (sistema sin activar en «solo consulta», usuario repetido, zona ya asignada) salían detrás de la ventana: parecía que se guardaba y luego no aparecía. Ahora salen dentro de la ventana. Además: si el administrador elige la manzana y olvida pulsar «Agregar», se agrega sola al guardar; el botón dice qué falta; y al guardar la lista se vuelve a pedir al servidor.
- **Actualizaciones de la app:** el navegador seguía con la versión vieja hasta recargar a mano. Ahora busca una versión nueva al abrir, al volver a la pestaña y cada 30 minutos, y muestra «Hay una versión nueva de UndreoCol · Actualizar» (no recarga sola, para no perder lo que se esté escribiendo).

### Agregado
- **Panel del proveedor en tiempo real («Centro de control»):** todos los acueductos en una pantalla que se actualiza sola, sin recargar.
  - Cada PC avisa que está vivo **cada 10 minutos** (`undreocol:latido`, estado técnico y tres conteos: suscriptores, lectores activos y lecturas del mes; nunca nombres ni datos de suscriptores).
  - El panel muestra: indicador «En vivo», contadores (acueductos, en línea, sin conexión, requieren atención, licencias por vencer, suscriptores), lista **«Requieren atención»** (licencia, conexión, copias, disco, versión desactualizada), **«Lo que pasa ahora»** (conexiones, activaciones, renovaciones en el momento), filtros y búsqueda.
  - Gratis y ligero: un Durable Object de Cloudflare reparte el estado por WebSocket y **la base solo se escribe si algo cambia o cada 6 horas**. Alcanza para ~500 acueductos en el plan gratis.
  - Pruebas: `servidor-licencias/pruebas/probar.sh` (ampliado) y `probar-navegador.sh` (navegador real); `LicenseOnlineTest` (+3).
- **Zonas escritas por el administrador al crear un lector:** en «Agregar lector» hay un botón **«Crear zona nueva (escribirla)»**: se escribe el sector, la zona, la manzana y el barrio, se crea y queda asignada al lector sin salir del formulario. El sector viene sugerido como **Limonar** y se indica la ubicación **Soacha, Cundinamarca** (también en el formulario de zonas de Suscriptores). El administrador puede escribir cualquier otro sector o barrio.
- Prueba de punta a punta `scripts/e2e_zonas_lector.mjs` (navegador real, base limpia).
- `check_i18n.py` ahora también detecta etiquetas indonesias que no son palabras comunes (RW, RT, Dusun, «No. HP», «Password Login», Tanjungsari).

### Corregido
- **Zonas de ejemplo en indonesio:** en una instalación nueva, «Agregar lector» y «Suscriptores» mostraban zonas inventadas («Dusun 1 / RW 05 / RT 01 - Tanjungsari»). Ya no hay zonas de ejemplo: solo aparecen las que cree el administrador. Las zonas vacías (sin suscriptores) ahora sí se pueden asignar a un lector.
- Etiquetas «RW» y «No. HP / Password Login» pasaron a «Zona» y «Celular». Los textos de reserva («RT -», «RW -») pasaron a «Manzana -» y «Zona -», y el perfil por defecto ya no dice «PAMSIMAS Tanjungsari» sino «Acueducto comunitario».
- Con zonas con nombres propios, el sector, la zona y la manzana de un suscriptor se leían mal en varias pantallas (esperaban nombres que empezaran por «Dusun», «RW» o «RT»): ahora se leen por posición.
- **Botón «Ingresar» en la portada pública:** la portada que se abre al instalar no tenía cómo llegar al inicio de sesión (el botón estaba en un componente sin uso). Ahora hay un botón «Ingresar» en la barra de arriba y en el menú del celular.
- El acceso directo «UndreoCol» (escritorio y menú Inicio) y «Abrir UndreoCol ahora» del final de la instalación abren directo la pantalla de ingreso (`/login`), no la portada pública.
- Página de **Ayuda** del lector y del administrador al día: foto obligatoria, trabajo sin señal, envío del recibo, conflictos de lecturas, conectar un celular, licencia y actualizaciones. Ya no dice «software libre (licencia MIT)»: UndreoCol es software propietario.

## [2026.11.29] — 2026-11-29

### Agregado
- **«Enviar recibo» por WhatsApp o correo (fase 2):**
  - En el detalle del suscriptor con autorización vigente y lectura del mes, el lector ve el recibo (lecturas, consumo, valor, recargo por mora si lo hay, fecha límite, medios de pago y teléfono del acueducto) y toca **«Enviar por WhatsApp»** o **«Enviar por correo»**: se abre WhatsApp (`wa.me`) o el correo del celular con todo escrito, y el lector solo toca *Enviar*.
  - **Sin señal también funciona:** si la lectura sigue en el celular, el valor se calcula con la misma fórmula del servidor (consumo × tarifa + cargo fijo + recargo si ya pasó la fecha límite) y el recibo lo avisa.
  - Muestra «Ya se envió por WhatsApp: fecha» y pide un segundo toque para reenviar. Si la factura ya está pagada o falta la lectura, no ofrece enviar.
  - Constancia en la oficina (`receipt_shares`): lector, canal, periodo, valor y destino **enmascarado** (`300 *** 4567`). Viaja por la cola del celular sin duplicarse (UUID) y queda en el registro de actividad.
  - Pruebas: `ReceiptShareTest` (7) y `scripts/e2e_recibo.mjs` (en navegador real, con y sin red).

## [2026.11.25] — 2026-11-25

### Agregado
- **Autorización de datos del suscriptor (Ley 1581), primera parte de «Enviar recibo»:**
  - En el detalle del suscriptor, el lector toca **«Pedir autorización y guardar contacto»**, lee un texto corto en voz alta y el suscriptor **firma con el dedo** (o autoriza de palabra con un testigo). Se guarda el celular o el correo.
  - Funciona **sin señal**: queda en la cola del celular con su firma y se envía sola al volver la conexión, sin duplicarse (UUID).
  - Constancia en el servidor: firma, fecha, lector, **versión del texto** y dato autorizado (`customer_consents`). El administrador puede **retirar la autorización** y entonces se borran el celular y el correo (la firma y la fecha se conservan).
  - El celular y el correo del suscriptor solo se escriben con una autorización: no se pueden cambiar por un formulario.
  - Pruebas: `CustomerConsentTest` (9) y `scripts/e2e_autorizacion.mjs` (en navegador real, con la red cortada).

## [2026.11.24-2] y anteriores (2026-11-19 a 2026-11-24)

Agrupadas como se registraron; el detalle de cada versión está en las [publicaciones de GitHub](https://github.com/digita1web/Undreocol/releases).

### Cambiado
- **Publicar una versión sube unos 26 MB en vez de ~130 MB.** Cada versión lleva solo la actualización automática. El instalador (100 MB, casi todo programas de terceros) vive en una publicación fija «instalador» y solo se vuelve a subir cuando cambia algo de la instalación. La página descarga de ahí.
- El paquete ya no lleva lo que no se usa: traducciones de fechas a otros idiomas, tipografías de PDF que ninguna factura usa y la consola de desarrollo «tinker».

### Agregado
- **Panel de licencias más seguro y más útil** (todo en el plan gratis de Cloudflare):
  - **Verificación en dos pasos**: contraseña más el código de una app del celular (Google o Microsoft Authenticator), con 8 códigos de emergencia.
  - **Salud de cada acueducto**: versión instalada, última copia de seguridad y espacio en disco, en colores. Así se ve un problema antes de que el cliente llame.
  - **Copia semanal de la base del panel** (se guardan 12), con descarga y restauración.
- **Kit del técnico en USB** (`scripts/preparar_kit.sh`): un menú para el PC del acueducto con 7 opciones:
  1. Revisar el PC antes de instalar.
  2. Instalar sin internet y sin ventanas intermedias (comprueba que el instalador esté íntegro).
  3. Activar la licencia.
  4. **Diagnosticar y reparar**: servidor, dirección del PC, tareas, firewall, red, hora, copias, base de datos, licencia y actualizaciones.
  5. **Acta de instalación y entrega** para imprimir y firmar.
  6. Conectar celulares.
  7. Recoger un diagnóstico para soporte, sin contraseñas ni llaves.
- **Licencia para instalar sin internet** en el panel: un archivo firmado por el tiempo contratado (por ejemplo, un año) que el kit instala con un clic. Si hay internet, el instalador activa en línea y deja la licencia atada al PC.
- **Copia de seguridad profesional de la llave maestra** (`scripts/licencias/respaldar_llave.sh`, también en el gestor de licencias): cifrada con AES-256 y una frase que se escribe en papel, comprobada sola al terminar, con instrucciones y un script para restaurar dentro de la USB. Reemplaza la copia anterior, que guardaba la llave sin cifrar.

### Corregido
- `publicar_version.sh` ya no se cae cuando GitHub responde con error (502/408) durante una conexión inestable: espera y reintenta las consultas, y si aun así no puede, deja la versión en borrador con un mensaje claro para volver a ejecutar el mismo comando.

### Agregado
- **Lectura automática del medidor mejorada con fotos reales de campo:**
  - Botones **«Girar»** y **«Enderezar»** en la foto del medidor: en campo, 5 de 9 fotos salieron de lado, al revés o inclinadas.
  - Compensa sombras y reflejos, ubica cada rodillo aunque el recuadro no quede exacto, descarta los números rojos y lee cada rodillo dos veces: Tesseract y comparación de formas con plantillas 0–9.
  - Reglas de sentido común con la lectura anterior: el medidor no retrocede y los rodillos de la izquierda suben a lo sumo uno al mes.
  - Medido con 9 fotos reales: **87 % de rodillos bien leídos** (antes 47 %) y **ninguna sugerencia equivocada sin aviso de duda**. El lector siempre confirma.
  - Banco de prueba con fotos reales: `scripts/banco_ocr.mjs`. Las fotos quedan fuera del repositorio.
- **Actualizaciones automáticas (sin instalador):** en *Ajustes → Actualizaciones* el sistema avisa «Hay una versión nueva» y el botón **«Actualizar ahora»** la instala en pocos minutos, con el mismo proceso del instalador: copia de seguridad antes y vuelta atrás sola si algo falla. Opcional: **actualizar sola de noche** (1:00–4:59 a. m.).
  - Solo se instala lo que está **firmado con la llave maestra** de Mateo Castro y con la huella correcta. Un paquete alterado se descarta.
  - Nunca vuelve a una versión vieja. Gratis: los archivos los sirve GitHub.
  - Cada versión publicada trae, además del instalador, `UndreoCol-Actualizacion.zip` y su manifiesto firmado.

### Corregido
- **HTTPS en Windows:** el PHP de Windows no trae certificados raíz, así que la activación de la licencia por internet habría fallado en un PC real. Ahora usa los certificados del propio Windows.

### Cambiado
- **La copia en la nube (Cloudflare R2) es opcional:** «Configurar copias de seguridad» pregunta si se quiere; respondiendo *n*, las copias van solo a la USB. Antes pedía siempre los datos de R2 y fallaba si se dejaban vacíos. La guía lo explica y recomienda una segunda USB fuera de la oficina.
- Documentación, página pública, aviso legal y licencia al día con la activación por correo y contraseña (antes hablaban solo de «clave de licencia») y con la versión v2026.11.22-2.

### Agregado
- **«¿Olvidó su contraseña?» que sí funciona:** el administrador del acueducto le pide a Mateo una contraseña nueva (botón «Contraseña nueva» del panel, con el mensaje listo para WhatsApp) y la escribe junto con el correo en la pantalla de entrada. El sistema la comprueba con el servidor de licencias y le pide crear una propia. Antes mandaba un código por correo que nunca llegaba, porque los PC no tienen correo configurado.
- *Mi cuenta* cambia la contraseña pidiendo la actual (también usaba ese código por correo).
- **Panel de licencias:** botón «Mi contraseña» para que el proveedor cambie la suya; al cambiarla se cierran las demás sesiones abiertas.
- **Contraseñas temporales de un solo uso:** sirven hasta 24 horas después de usarlas por primera vez. Un mensaje viejo de WhatsApp ya no sirve para entrar.
- **Licencias con correo y contraseña (servidor en línea):** Mateo Castro tiene un **panel de licencias** en internet (Cloudflare, gratis) donde crea cada acueducto y obtiene un correo y una contraseña temporal para entregar, con el mensaje listo para WhatsApp.
  - El acueducto escribe ese correo y esa contraseña en el instalador (o en *Ajustes → Licencia*). Su PC queda activado, y el administrador entra con esos mismos datos (le pide cambiar la contraseña).
  - **Se renueva solo:** cuando Mateo renueva en el panel, el PC recibe la licencia nueva al abrir el sistema o en la copia diaria. Botón «Actualizar licencia ahora».
  - **Una cuenta, un PC:** la licencia queda atada al PC. Si se copia la base a otro PC, queda en solo consulta. Para pasar a un PC nuevo, Mateo «libera» el viejo en el panel.
  - Desde el panel también se suspende, se reactiva, se genera una contraseña nueva y se ve el historial.
  - La llave maestra queda guardada como secreto en Cloudflare: las claves manuales siguen sirviendo («Tengo una clave»).
  - `servidor-licencias/desplegar.sh` lo publica con un solo comando. **Publicado** en <https://undreocol-licencias.undreocol-servidor-licencias.workers.dev/panel>.
- **`CLAUDE.md`**: instrucciones que todo chat lee al empezar. Incluye responder en español, las reglas del proyecto y el **cierre de sesión igual siempre** (bloque «Lo que le toca» con los comandos de subir y publicar).
- `publicar_version.sh` seguro ante cortes: crea la versión como borrador, sube con reintentos, comprueba la huella y solo entonces publica.
- **Conectar un celular con código QR:** pantalla nueva en *Registros → Conectar un celular*, con un QR para imprimir.
  - El lector lo escanea con la cámara y se abre una guía en su celular: descargar el certificado, instalarlo (con pasos por marca y el botón «Comprobar», que confirma si quedó bien) y abrir UndreoCol.
  - Botón **«Instalar app»** en la app del lector.
  - Ya no hay que escribir direcciones.
- **Versión v2026.11.21 publicada** en GitHub Releases, con `UndreoCol-Instalador.exe` y su huella SHA-256. La página pública ya enlaza la descarga.
- `scripts/publicar_version.sh`: publica una versión con un solo comando.
- `PROJECT_OVERVIEW.md` reescrito en español con el mapa técnico actual; el original de PAMSIMAS quedó en `docs/legacy/`.
- **Tamaños de factura:** cada acueducto elige en Ajustes **1, 2 o 4 facturas por hoja carta**. Con 4 por hoja salen en cuadrícula de 2×2, compactas pero legibles. Cada lote recuerda su tamaño.
- Página pública: contacto por WhatsApp y correo.
- **Factura nueva (plantilla V2)**, con el diseño que entregó el usuario: **2 por hoja carta**, con línea de corte.
  - Encabezado con logo, nombre, NIT y teléfono, más «FACTURA», número y fecha.
  - Usuario, código, dirección y periodo; lecturas y consumo; conceptos.
  - Franja de TOTAL A PAGAR; fecha límite de pago, referencia y firma; notas y contacto.
  - Cada acueducto agrega en Ajustes su **teléfono, correo, página web y color**. Los colores claros que no se leerían impresos se rechazan.
  - Las facturas ya impresas conservan su diseño de 3 por hoja.
- **Gestor de licencias con ventanas** para el proveedor (ícono en el escritorio): emitir, renovar, ver vencimientos y revisar claves, con registro.
- **Instalador `UndreoCol-Instalador.exe`** como un programa común:
  - Asistente en español con la licencia, la clave y la opción de restaurar.
  - Trae PHP, Caddy, restic y Visual C++ verificados, así que no depende de descargas.
  - El mismo archivo actualiza si UndreoCol ya está instalado.
  - Accesos directos, entrada en «Agregar o quitar programas» y desinstalador que conserva los datos.
  - Reinstalar recupera todo.
- **Página pública** (`landing/`) con capturas reales, preguntas frecuentes, descarga y contacto por WhatsApp, correo y formulario. Se publica en GitHub Pages.
- Prueba 4 del instalador: desinstalar conservando los datos, reinstalar y recuperar todo, y desinstalar borrando.
- **AVISO-LEGAL.md** y un recuadro al inicio del README: el código es público solo para consulta y su uso sin autorización está prohibido (derecho de autor, Colombia).
- **Licencia por suscripción:** clave firmada (Ed25519) por el proveedor, validada sin internet. Avisa 15 días antes, da 10 días de gracia y después deja el sistema en **solo consulta**; los datos nunca se borran. Incluye la tarjeta *Ajustes → Licencia*, un aviso visible en todas las pantallas del administrador, `php artisan undreocol:licencia`, `-ClaveLicencia` en el instalador, la herramienta del proveedor `scripts/licencias/licencia.php` y `LicenseTest` (7 tests).
- **Instalación en Windows (punto 5)** — carpeta [`instalacion/`](instalacion/) y guía [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md): paquete `.zip` (`construir_paquete.sh`), `INSTALAR.bat` con PHP 8.4, Caddy y restic descargados de sitios oficiales y verificados con SHA-256, base SQLite y fotos en `C:\UndreoCol\datos` (fuera del código), `.env` de producción con contraseña inicial aleatoria, arranque automático al encender el PC y firewall solo para red privada.
- **HTTPS en la red local** con autoridad certificadora propia (Caddy `tls internal`): el certificado raíz se baja en cada celular desde `http://IP/ca.crt`. Con él, la app del lector **abre sin señal tras recargar** (resuelve HARNESS T16); probado en Chromium sobre una IP de la red.
- **Copias de seguridad cifradas** (restic) a memoria USB y a Cloudflare R2, diarias, con 7 diarias + 4 semanales; base copiada con `VACUUM INTO` (nunca el archivo abierto) más `storage/app`, `.env` y la CA. Alerta en el Escritorio si fallan. Clave de cifrado fuera del repositorio (hoja en papel).
- **Restauración** en un PC nuevo (`INSTALAR.bat` → 2, `RESTAURAR.bat`) y **actualización** sin perder datos con copia previa y vuelta atrás automática (`ACTUALIZAR.bat`); `CAMBIAR-IP.bat`, `ESTADO.bat`, `COPIA-AHORA.bat`.
- Comandos `php artisan undreocol:respaldo` y `undreocol:verificar`; `RespaldoCommandsTest` (4 tests, total 85).
- Pruebas en Linux con los mismos scripts: `instalacion/pruebas/probar_todo.sh` (instalación + HTTPS + sin conexión, copia + restauración con fotos idénticas, actualización con migración y con migración rota). `e2e_sin_conexion.mjs` y `smoke_ui.mjs` aceptan HTTPS.
- `bootstrap/app.php` lee `bootstrap/ruta-datos.php` (solo existe en instalaciones de Windows) para mover `storage` fuera del código.

- **Foto obligatoria del medidor:** sin foto no se guarda la lectura. Se comprime en el celular, se guarda con la lectura (también sin señal) y sube sola después de sincronizar. Disco privado; el servidor nunca reemplaza una foto ya guardada. `59e056e`
- **OCR sin conexión (Tesseract.js):** el lector encierra los rodillos negros con un recuadro que se mueve y se redimensiona. La app sugiere el número y resalta los rodillos dudosos; el lector confirma con "Usar X m³" o escribe el número. El motor se descarga una vez con señal y queda guardado en el celular.
- *Ajustes → Medidor:* cantidad de rodillos negros del modelo (3–8; Rain Meter LXSG‑13D1 = 5).
- **"Ver foto"** para el administrador en *Conflictos de lecturas* (foto del celular y de la lectura registrada) y en la ficha del lector, junto con lo que sugirió el OCR.
- `MeterPhotoTest` (6 tests). La prueba `scripts/e2e_sin_conexion.mjs` ahora cubre foto obligatoria, OCR sin red y subida de fotos.
- **Lectura sin conexión:** el lector descarga su ruta con señal y registra lecturas sin cobertura. Se guardan en el celular (IndexedDB, almacenamiento persistente) y se sincronizan solas al volver la conexión, por ejemplo con el Wi‑Fi de la oficina.
- **Sincronización sin duplicados:** cada lectura lleva un UUID generado en el celular y reenviar nunca duplica. Una lectura inválida no bloquea las demás, y nada se borra del celular sin confirmación del servidor.
- **Conflictos:** si ya existía una lectura del suscriptor ese mes, no se sobrescribe; el administrador decide en *Facturación → Conflictos de lecturas*.
- Pantalla *Sincronización* del lector (pendientes, rechazadas con opción de corregir y reenviar, en revisión) e indicador en la barra superior ("Sin conexión · N por enviar", "Al día").
- `OfflineSyncTest` (8 tests) y `scripts/e2e_sin_conexion.mjs` (prueba real con la red cortada).
- **Sin contraseñas por defecto:** el administrador inicial recibe una contraseña aleatoria (o la de `INITIAL_ADMIN_PASSWORD` si es fuerte) y debe cambiarla al primer ingreso; los lectores reciben una contraseña temporal que se muestra una sola vez. Pantalla de cambio obligatorio, "Restablecer contraseña" en la ficha del lector y "Cambiar contraseña" en el perfil del lector.
- `PasswordSecurityTest` (7 tests) y prueba de punta a punta que incluye el cambio obligatorio.
- **Pagos en la oficina** (*Facturación → Registrar pagos*): buscar suscriptor, registrar pago por Nequi, Daviplata o transferencia (efectivo opcional) con número de comprobante único por medio, fecha de recibido, nota y soporte privado. Incluye totales del mes por medio y anulación con motivo.
- **Medios de pago configurables** en Ajustes; una caja por medio (Nequi, Daviplata, Cuenta bancaria, Caja efectivo).
- Ficha del lector con lecturas del periodo, pendientes e historial de lecturas.
- Tablero: recaudado del mes, facturas por pagar y saldo de todas las cajas.
- `scripts/e2e_pago_oficina.mjs`: prueba de punta a punta del pago en la interfaz real.
- **Nombre y marca UndreoCol** (creador: Mateo Castro), con logo genérico de gota de agua, favicon e íconos de la app instalable. `a32c4f0`, `34c9123`
- **Recibo editable por acueducto** en *Ajustes → Formato del recibo*: nombre, dos líneas libres (NIT, dirección), ciudad, título, nombre del cargo fijo, texto del sello, símbolo de moneda y hasta 5 notas con `{dia_vencimiento}` y `{recargo}`. Incluye vista previa en vivo. `a32c4f0`
- **Logo propio del acueducto** en el recibo (PNG/JPG ≤ 1 MB), con opción de volver al genérico. `34c9123`
- Cada recibo impreso **conserva** el formato, firmante y logo con que se imprimió. `a32c4f0`, `34c9123`
- El informe financiero (pantalla, PDF y Word) usa el nombre, NIT, ciudad y firmante del acueducto. `0dea09e`
- Mensajes de validación en español (`be/lang/es/validation.php`). `52097a2`
- Migración que pasa la moneda de las cajas a COP; es reversible. `bbedf1b`
- Herramientas de verificación: `scripts/check_i18n.py` y `scripts/smoke_ui.mjs`; CI con PHP 8.4, tests, lint y chequeo de idioma. `0f5d9b1`
- Documentos `HARNESS.md` y `CHANGELOG.md`.
- 43 tests nuevos de backend (de 32 a 75).

### Cambiado
- **UndreoCol pasa a ser software propietario de Mateo Castro**, de uso por suscripción (antes MIT). El aviso MIT de PAMSIMAS y los de terceros (incluidas las bibliotecas LGPL de PDF) están en `THIRD-PARTY-NOTICES.md`.
- Copias de seguridad **dos veces al día**: 1:00 p. m. y 4:30 p. m., antes del cierre de la oficina.
- **Instalador de Windows (auditoría):**
  - La comprobación final del instalador fallaba siempre en Windows PowerShell 5.1 (cabecera `Host` restringida). Ahora pide `https://IP/api/health` a la dirección real de los celulares, sin proxy.
  - SQLite en modo WAL con espera de 15 s ante bloqueos, porque 4 procesos PHP escriben a la vez.
  - php‑cgi se recicla cada 5000 peticiones (antes 500), y Caddy reintenta con otro proceso en vez de responder 502.
  - Actualizar ya no puede sobrescribir la base con una copia a medias.
  - Restaurar y volver atrás quitan los archivos `-wal`/`-shm` viejos.
  - `CAMBIAR-IP`, `ESTADO` y la restauración advierten que cambiar la dirección deja atascadas las lecturas sin enviar de los celulares.
- **Nombre correcto: UndreoCol** (antes se escribía "Undrecol" por error). Se aplica el kit de marca [`undreocol_brand_kit/`](undreocol_brand_kit/): símbolo U con flecha en el menú, el inicio de sesión y el sitio público; íconos de la app instalable y favicon; logo genérico del recibo; paleta verde (#06A96F / #00D39A). En textos y botones se usa un verde más oscuro (#007A55) para conservar el contraste AA. La franja del título del recibo pasa a un verde muy claro, legible en blanco y negro. Los identificadores internos cambian a `undreocol` (almacenamiento del celular, cachés, eventos).
- Sesión del lector: 12 horas sin actividad (antes 60 minutos, que no alcanzaban para una jornada sin señal).
- Al guardar una lectura con consumo 0 (igual a la anterior), ahora se permite.
- **El celular ya no es la contraseña del lector**; cambiarlo no afecta el acceso. Política mínima: 8+ caracteres con letras y números, distinta del usuario y del celular.
- Volver a ejecutar el seeder ya no restablece la contraseña del administrador.
- Dependencias actualizadas sin cambio de versión mayor: Laravel 12.73, Symfony 7.4.23, CommonMark 2.10.7 (`composer audit` = 0) y `dompurify` 3.4.18 (`npm audit --omit=dev` = 0).
- El rol del lector se muestra como "Lector de medidores"; el género vacío ya no aparece como "Hombre".
- **El lector solo registra lecturas**: se retiran sus pantallas de Cobros y Entregas; al guardar una lectura pasa al siguiente suscriptor pendiente. Se elimina "Verificar entregas" del menú (queda solo como historial).
- Ayudas y pregunta frecuente pública: el pago se hace en la oficina; el lector no recibe dinero.
- Migración `office_payments`: medio de pago, tipo de caja y estado del pago pasan de `enum` a texto; nuevas columnas `reference` y `registered_by`; la caja QRIS heredada se elimina solo si no tiene historial.
- **Toda la interfaz en español** (administración, lector, sitio público), con moneda en pesos (`$ 12.500`), fechas `es-CO`, zona horaria `America/Bogota` y meses en español. `0dea09e` … `0f5d9b1`
- Mensajes del backend, registros de auditoría y correo de recuperación de contraseña en español. `52097a2`
- Rutas en español: `/sitio`, `/admin/...`, `/lector/...`. `0dea09e`
- Términos: suscriptor, lector, entrega, recibo, caja, sector/zona/manzana/barrio. Los códigos internos de BD/API no cambian; se traducen al mostrarse.
- Códigos visibles: recibos `REC-`, suscriptores `SUS-` (continúa la numeración de `PAM-`), lectores `LEC-`. `34c9123`, `0f5d9b1`
- Instalación real (`SEED_DEMO_DATA=false`): solo el administrador, sin zonas, cajas en COP y textos públicos genéricos. `bbedf1b`
- Configuración por defecto: SQLite, sin Reverb, `VITE_USE_MOCK_API=false`, PHP `^8.4`. `a32c4f0`
- Normalizador de WhatsApp para Colombia (+57). `16a303c`
- README nuevo en español; el original pasa a `docs/legacy/`. `a32c4f0`

### Corregido
- La hora de las lecturas enviadas desde el celular se guardaba en UTC: las tomadas después de las 7 p. m. quedaban con la fecha del día siguiente.
- Se podía corregir la lectura de una factura ya pagada, y el pago quedaba descuadrado frente al nuevo total.
- Dos envíos simultáneos de la misma lectura producían un error 500 en lugar de un conflicto.
- Mientras cargaba, la app del lector mostraba el perfil de demostración ("Budi Santoso").
- Una **cuenta desactivada no cerraba sesión** (se comparaba el texto del error), y un error 5xx sí la cerraba. Ahora usa un tipo de error (`SessionInvalidError`). `0dea09e`
- Los ajustes del seeder de instalación se guardaban **doblemente codificados** y el sistema ignoraba sus valores sin avisar. `bbedf1b`
- WhatsApp convertía números `0…` al indicativo de Indonesia (`62`) en tres lugares. `16a303c`
- El correo de recuperación insertaba nombre y código sin escapar. `52097a2`
- La ayuda decía 4 recibos por hoja; son 3. `d38fcb9`
- Códigos de estado que se mostraban crudos (medio de pago, género, estado en el detalle del lector), tarifa mostrada como `3000,00` y mensaje de zona con el código interno `dusun`. `0f5d9b1`

### Eliminado
- Datos personales de la desarrolladora original en la pantalla de ayuda. `d38fcb9`
- Contenido de Tanjungsari (Indonesia): mapa real de la red, zonas, directivos ficticios, teléfonos y membrete del gobierno local. `16a303c`, `bbedf1b`
- Lector ficticio con contraseña conocida en la instalación real. `bbedf1b`
- Código y recursos sin uso: `AdminUtilityPages.tsx`, 6 páginas o componentes públicos huérfanos e imágenes con la marca anterior. `a32c4f0`, `34c9123`, `16a303c`

### Seguridad
- Se eliminan las contraseñas por defecto y la regla "contraseña = celular"; una migración obliga a cambiar la contraseña a las cuentas que aún las usen.
- Corrige 13 avisos de seguridad de dependencias PHP (Laravel, Symfony, CommonMark) y 1 de JavaScript (`dompurify`).
- `logo_path` solo lo asigna el servidor; rutas manipuladas caen al logo genérico. No se aceptan SVG. `34c9123`
- Ya no se crea una cuenta de lector con contraseña conocida al instalar. `bbedf1b`

### Pendiente
Ver [HARNESS.md §7](HARNESS.md#7-pendientes-conocidos).
