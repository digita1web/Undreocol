# Registro de cambios

Aquí anoto lo que va cambiando en UndreoCol, de lo más nuevo a lo más viejo. Las versiones llevan la fecha en que salieron (año, mes y día), y si salió más de una el mismo día, un -2, -3, etc.

## Sin publicar

### Documentación con capturas y página pública
- El README se rehízo con capturas del sistema (oficina, app del lector, recibo, página pública y panel del proveedor), un diagrama de cómo funciona, el estado real del proyecto y la sección de seguridad. Las capturas usan una oficina de **demostración con datos inventados**; se rehacen con `scripts/capturas/regenerar.sh`.
- **Página pública:** el nombre del acueducto en el encabezado se veía con los rabillos de la «g», la «p» y la «y» cortados («Aguas» parecía «Aquas»). Corregido.

## 2026.12.10-2 (10 de diciembre de 2026)

Arreglos que salieron de una auditoría de pruebas automáticas con Playwright (el informe está en `docs/AUDITORIA-QA-2026-12-08.md`). Cada uno tiene ahora una prueba que avisa si vuelve a pasar.

### Seguridad: auditoría con herramientas estándar y correcciones (informe: `docs/AUDITORIA-SEGURIDAD-2026-12-10.md`)
- **App del lector (APK):** Capacitor 8.3.8 tenía una vulnerabilidad **crítica** publicada (carga de contenido remoto con el origen de la app); se subió a 8.6.3. **Hay que publicar el APK nuevo** para que llegue a los celulares.
- **Servidor:** Laravel 12.75 → 12.77 y Guzzle 7.15 → 7.18 (11 avisos de seguridad medios y bajos). Todo `/api/*` responde siempre en JSON (antes, una petición sin la cabecera JSON daba un error 500 en HTML). El servidor ya no revela la versión de PHP, y el túnel trae cabeceras de seguridad completas.
- **Auditoría repetible:** `scripts/auditoria/auditar.sh` revisa secretos en todo el historial (gitleaks), dependencias (osv-scanner, npm y composer audit), configuración (trivy) y código (semgrep); con `NUCLEI` y `ZAP_SH` también ataca el túnel (398 intentos de evasión propios, nuclei y OWASP ZAP activo). Resultado: 0 secretos, 0 vulnerabilidades en lo que se entrega, 0 alertas.
- El servidor de licencias se probó contra XSS guardado, inyección SQL, acceso sin sesión y redirecciones abiertas.

### Conexión en tiempo real con el panel del proveedor
- Mientras alguien **usa** el sistema, el propio sistema avisa al panel del proveedor que el PC está en línea (como mucho cada 4 minutos y sin hacer esperar a nadie), además de la tarea de cada 10 minutos. Si no puede avisar, anota el motivo (sin internet, certificado, servidor caído…) y espera 10 minutos antes de reintentar.
- `ESTADO.bat` muestra si el aviso llega al panel y, si no, por qué; `datos\logs\latido.log` guarda los fallos.
- La ficha de cada acueducto en el panel muestra «En línea · hace N min» con el dato en vivo (antes mostraba la hora guardada en la base de datos, que se escribe como mucho cada 6 horas y podía parecer de hace días).

### Acceso por datos móviles automático y más seguro
- **Sin pegar tokens:** en el panel del proveedor, cada acueducto tiene «Acceso por internet»: se escribe un nombre (por ejemplo `limonar`) y el servidor de licencias crea el túnel en Cloudflare. El PC lo recibe solo al activarse con su correo y contraseña, o en unos 10 minutos si ya estaba instalado, y deja el servicio funcionando. También se puede cambiar la llave del túnel o quitarlo, y al suspender la cuenta o pasar a un PC nuevo el túnel se corta o se cambia solo.
- **Seguridad del PC:** el PC no abre puertos y su IP no se publica. Por internet solo pasa lo que necesita el celular del lector; el panel del administrador, la web, la API de administración y los archivos no salen de la oficina. Se limitan los métodos y el tamaño de lo que se sube, y el token del túnel va cifrado en el PC, no se guarda en el servidor ni aparece en ningún registro.
- Falta: crear en Cloudflare el permiso limitado para los túneles (`desplegar.sh` explica cómo), publicar el servidor de licencias y probar con un PC con Windows y un túnel real.

### Instalador: túnel de Cloudflare (cloudflared) para usar el sistema con datos móviles
- El instalador ahora trae **cloudflared** (Apache‑2.0) con versión y huella SHA‑256 fijas, igual que PHP, Caddy y restic: va dentro del `.exe` (se instala sin internet) y el instalador se detiene si la huella no coincide.
- Si el técnico entrega el **token del acueducto** (`/TOKENTUNEL=` y `/URLPUBLICA=` en la instalación sin ventanas, o `TUNEL.bat` en un PC ya instalado), lo deja como **servicio de Windows**: arranca solo con el PC, se reinicia si se cae y usa siempre http2. El QR de los lectores pasa al modo público (sin certificado).
- Seguridad: el sitio que Caddy abre para el túnel escucha **solo en el propio PC** (nunca en la red de la oficina) y no entrega ni el certificado ni el APK; el token no queda en ningún registro.
- Incluye el APK del lector nuevo (con el icono de UndreoCol).
- **Falta probar en un PC con Windows y un túnel real** (el servicio y la conexión con Cloudflare); lo demás está probado en Linux.

### App del lector: icono de UndreoCol
- La app del celular mostraba el icono azul genérico de Capacitor. Ahora lleva el símbolo verde de UndreoCol (el mismo de la página y de la app instalada desde el navegador), en icono redondo, cuadrado y adaptable de Android. El APK se volvió a armar con la misma firma de siempre, así que los celulares lo instalan encima del anterior.

### Página pública: sección de descarga más clara
- Las dos descargas están en tarjetas separadas y alineadas: **Windows** (instalador .exe, botón blanco principal) y **Android** (app del lector .apk, botón de contorno del mismo tamaño). Cada una trae su icono, versión o peso y botón; en el celular se apilan.
- Cada tarjeta muestra la **huella SHA‑256** en letra monoespaciada con un botón «Copiar». El aviso «Windows protegió su PC» queda a la derecha, alineado con las tarjetas.
- **Conectada a las publicaciones de GitHub:** los dos botones bajan siempre lo último de la publicación fija «instalador», y cada tarjeta muestra la versión, la fecha, el peso y la huella SHA‑256 de ese archivo, leídas de GitHub. Al publicar una versión nueva, la página se pone al día sola, sin cambiar nada en ella.
- Probada con capturas en escritorio y a 390 px (sin desplazamiento horizontal) y contra la API real de GitHub.

### Nuevo: app del lector (APK) y conexión del celular con un QR
- **Una sola app para todos los acueductos, sin instalar certificados.** El administrador genera un código QR por lector (Lectores → su nombre → «Conectar celular (QR)»). El lector instala la app, lo escanea y queda conectado. El código vale 15 minutos y sirve una sola vez; no lleva contraseñas.
- **La app confía solo en el certificado de su oficina**: la huella del certificado viaja en el QR y la app rechaza cualquier otro.
- **Funciona sin señal**, con la misma lógica de siempre (cola de lecturas, fotos, reconocimiento del medidor), y envía al llegar al wifi de la oficina.
- El PC sirve la app en `/app.apk`. Falta probarla en un celular Android real (CONTINUIDAD, fila 9c).
- **Descarga desde la página pública:** `publicar_version.sh` sube la app del lector a la publicación «instalador» (comprueba su firma y su huella en GitHub) y la página muestra el botón «Descargar la app del lector» con su huella; el botón solo aparece cuando el archivo ya está publicado. «Conectar un celular» muestra la huella del APK de ese PC. La página aclara ahora que hay dos formas de conectar el celular (app o navegador).
- La guía del celular ahora comprueba sola el certificado, y «Conectar un celular» explica el error «No se puede acceder a este sitio» y ofrece un QR para unir el celular al wifi.

### Nuevo: preparación para usar UndreoCol con datos móviles (dominio undreocol.com)
- Se compró el dominio y se probó, contra la cuenta real de Cloudflare, que cada acueducto puede tener su dirección propia (`<acueducto>.undreocol.com`) con certificado público, sin instalar nada en los celulares. Todavía no está en el instalador: ver CONTINUIDAD, fila 6.
- **El código QR ya sirve con la dirección en internet:** cuando el acueducto tenga su dirección (`<acueducto>.undreocol.com`), el QR del lector no necesita certificado de la oficina y funciona también con datos móviles. La app solo acepta direcciones de `undreocol.com`, y un celular que antes estaba conectado por la red de la oficina se pasa con «Conectar de nuevo con un código QR».
- **Límites de intentos por persona también por internet:** detrás del túnel todas las visitas llegaban al PC con la misma dirección, y diez intentos fallidos de cualquiera habrían bloqueado a todos los lectores del acueducto. Ahora el sistema usa la dirección real que entrega Cloudflare, y desde el Wi‑Fi de la oficina no se puede falsificar.
- Herramienta para el proveedor: `scripts/cloudflare/tunel_acueducto.py` crea, consulta o borra el túnel de un acueducto sin pisar nunca registros DNS ajenos.

### Arreglos
- **Pagos: la búsqueda ya no se reemplaza sola.** En un PC lento, si se buscaba un suscriptor antes de que terminara de cargar la lista, la lista completa llegaba después y tapaba el resultado, y se podía registrar el pago en la fila de otro suscriptor. Ahora solo se muestra la respuesta de la última consulta.
- **Fechas en hora de Colombia.** Gastos y Caja proponían la fecha de mañana después de las 7 de la noche (usaban la hora de Londres). Un gasto del 31 de diciembre caía en el informe de enero. Ahora usan la hora de Colombia aunque el reloj de Windows esté mal configurado.
- **No se aceptan fechas futuras** en gastos ni en movimientos de caja.
- **El informe mensual cuadra siempre.** Cuando se anulaba un gasto, las filas no sumaban lo mismo que los totales. Ahora filas y totales salen de los mismos movimientos de caja: el gasto anulado aparece como gasto y su reversión como ingreso, como en cualquier libro contable.
- **Guardar un gasto es todo o nada.** Si la caja no tenía saldo, quedaba un borrador suelto (y otro con cada intento). Ahora, si no alcanza, no queda nada guardado y el mensaje lo dice.
- **Retirar la autorización de datos desde la oficina (Ley 1581).** En el detalle del suscriptor hay un botón «Retirar autorización de datos» con confirmación. Borra el celular y el correo, conserva la constancia y queda en el registro de actividad. Antes la Ayuda decía que se podía, pero no había cómo.
- **«¿Olvidó su contraseña?» ya no se bloquea por intentos de ingreso.** Cinco ingresos fallidos dejaban bloqueada la recuperación 15 minutos, porque compartían el mismo contador. Ahora cada acción tiene su propio límite, y el de ingreso es por usuario: quien se equivoca no bloquea a los demás de la oficina.
- **Suscriptores: el motivo del rechazo se ve.** Si la cédula o el medidor ya eran de otro suscriptor, el aviso quedaba detrás de la ventana del formulario. Ahora sale dentro de la ventana.
- **Textos en indonesio que quedaban:** en la ventana de gastos, en Transparencia por zona, en el perfil público (directivos) y en el detalle de entregas. Los mensajes del servidor que salían en inglés (por ejemplo, una fecha futura) ahora salen en español.
- La app instalable declara su idioma como español de Colombia (decía indonesio).
- El informe no deja descargar el PDF ni imprimir mientras carga, y si el PDF falla lo dice.
- Un suscriptor guardado sin sector toma el sector de su manzana.
- La revisión automática de idioma tenía un punto ciego (el texto pegado a un valor, como «Saldo {valor}»): ya lo revisa.

## 2026.12.06-3 (6 de diciembre de 2026)

### Arreglos
- **Actualizaciones más claras y más seguras de encontrar.** En Ajustes → Actualizaciones ahora se ve la versión instalada y la última publicada, así se sabe si el PC está al día. Si no pudo revisar, sale un recuadro rojo con el motivo y qué hacer, en vez de una línea pequeña. Al pulsar «Buscar ahora» siempre responde: hay versión nueva, ya tiene la última o cuál fue el problema.
- Si el internet falla un momento, la búsqueda y la descarga reintentan solas. Si Windows no reconoce el certificado de GitHub (pasa en PC sin actualizar o con la hora mal), igual descarga, porque la firma y la huella de la actualización se comprueban de todas formas antes de instalar.
- La descarga queda fija en la versión que se encontró. Antes, si salía otra versión justo mientras se descargaba, el archivo se mezclaba y había que empezar de nuevo.

## 2026.12.06-2 (6 de diciembre de 2026)

### Nuevo
- **Reimprimir recibos.** En Facturación → Imprimir recibos ahora se puede marcar un recibo que ya se imprimió y volver a imprimirlo las veces que el administrador quiera. Sale igual a la primera vez (mismos valores, formato y logo) y cada reimpresión queda anotada en el registro de actividad.

### Arreglos
- «Anular impresión» fallaba con el mensaje «Debe enviar el encabezado Idempotency-Key». Ya funciona.

## 2026.12.06 (6 de diciembre de 2026)

### Nuevo
- **El lector puede crear la manzana desde el celular.** Si al registrar un suscriptor nuevo la manzana no está en su ruta, ya no se queda bloqueado: la escribe, toca «+ Crear» y pone el barrio. Al sincronizar, la manzana se crea en la oficina dentro de la zona del lector, queda en su ruta y el suscriptor llega con su dirección completa. Si esa manzana ya existía no se repite, y si es de la ruta de otro lector la app dice de quién es. En el registro de actividad queda quién la creó.

### Arreglos
- **Página de descarga.** Debajo del botón ahora sale la versión completa, por ejemplo «Versión 2026.12.05-4». Antes solo salía la fecha, y las versiones del mismo día se veían iguales.
- **Ya no se pueden bajar instaladores viejos.** Seis versiones de noviembre todavía tenían su instalador en la lista de versiones de GitHub, y alguien podía bajar uno viejo sin darse cuenta. Los quité, y el script de publicar ahora los borra solo cada vez que sale una versión. Los archivos de actualización de los PC no se tocan.

## 2026.12.05-4 (6 de diciembre de 2026)

### Nuevo
- **Escanear medidor desde la app del lector.** El fontanero toma la foto del medidor y escribe la serie que trae impresa (por ejemplo 26 012680).
  - Si la serie ya está registrada, se abre la lectura de ese suscriptor.
  - Si no, se la puede asignar a un suscriptor que ya existe (así se van registrando los medidores de los suscriptores actuales) o registrar uno nuevo con nombre completo, cédula, celular WhatsApp, manzana, barrio, lote, fecha de fabricación del medidor, autorización de datos y primera lectura con foto. El suscriptor queda activo de una vez.
  - Funciona sin señal y se envía solo después, sin repetirse. Ni la cédula ni la serie se pueden repetir: si ya existen, la app dice de quién son. Si la serie se parece mucho a otra (cambia un solo número), la app pregunta antes, por si fue un error al escribir.
  - La manzana se escribe, con sugerencias de las manzanas de la ruta, y la pantalla trae una guía corta de cómo usarla.
- **Cámara con semáforo.** Al acercar el celular al medidor, el círculo de la guía se pone rojo, amarillo o verde y dice qué corregir: muy oscuro (prenda la linterna), acérquese, quédese quieto, borroso, reflejo o demasiada luz. En verde, después de más o menos un segundo, la foto se toma sola y el celular vibra. La foto automática se puede apagar, y el botón de tomar foto funciona siempre. Probé que una esfera blanca bajo el sol fuerte no la confunda con un reflejo.
- **La serie del medidor en el detalle del suscriptor.** En la oficina se ve con la fecha de fabricación, el lote, la cédula y el celular. En la app del lector se ven la serie y el lote, o «Sin registrar» si todavía no tiene.
- **Suscriptores en la oficina.** La cédula es obligatoria para los nuevos. Se agregan lote, serie y fecha de fabricación del medidor, y celular y correo con la casilla de que el suscriptor autorizó. Se puede buscar por cédula o por serie. La cédula nunca llega al celular del lector, ni a la página pública, ni al recibo.
- **Actualizar desde el sistema con barra de avance.** En Ajustes → Actualizaciones ahora está «Descargar versión nueva», con porcentaje, velocidad y tiempo que falta. Si se va el internet o se cierra la ventana, sigue donde iba. Después, «Instalar ahora» empieza de inmediato (antes podía tardar hasta 10 minutos) y muestra cada paso hasta el «¡Listo!». Siempre hace copia de seguridad antes y, si algo sale mal, vuelve sola a la versión anterior.

### Seguridad
- Actualicé librerías que tenían avisos de seguridad: Laravel, Symfony y DOMPurify. Las revisiones de `composer audit` y `npm audit` quedaron en cero.
- Quité unas rutas viejas para cambiar la contraseña con un código por correo. No se usaban (los PC no envían correo) y eran una puerta abierta de más.
- Agregué una prueba fija que revisa que la página pública nunca muestre nombres, direcciones, códigos, celulares ni correos de los suscriptores.

### Arreglos
- **Dos personas cobrando al mismo tiempo.** Algunos pagos fallaban con «database is locked», y en un caso el pago quedó guardado aunque la pantalla mostró error, lo que podía llevar a cobrarlo dos veces. Ahora la base espera su turno en vez de fallar. En la prueba con usuarios simulados pasaron 60 de 60 pagos sin un error.
- **Fotos rotas en Windows.** Las fotos de los lectores y de la junta, la imagen del mapa y los soportes de pago no se veían en el PC de la oficina. Ya se muestran.
- Los errores normales de quien usa el sistema (un comprobante repetido, un suscriptor fuera de la zona) ya no se anotan en el registro como si fueran fallas.
- **Pantalla de entrada.** Si el celular no alcanza el PC de la oficina, ya no sale «Failed to fetch» en inglés. Ahora dice que no hay conexión con el PC y qué revisar. Y solo dice «contraseña incorrecta» cuando de verdad lo es.

## 2026.12.05-2 (5 de diciembre de 2026)

### Cambios
- **Más liviano para PC de 4 GB.** Lo medí con Lighthouse, la herramienta gratis de Google, simulando un procesador cuatro veces más lento.
  - En equipos con poca memoria el sistema se pone solo en modo liviano: sin animaciones ni efectos de vidrio. La página pública pasó de 6,1 a 0,4 segundos de navegador trabado. Todo se ve igual, solo deja de moverse.
  - La foto de la portada pasó de 3 MB a 195 KB.
  - En un PC de 4 GB el servidor usa 2 procesos de PHP en vez de 4, con menos memoria para cada parte. Esto les llega a los PC ya instalados con la actualización normal.
- **El botón de la página siempre baja la versión más reciente.** El instalador se sube con cada versión, y debajo del botón se ve cuál es, de qué fecha y cuánto pesa.

### Arreglos
- Lo que el lector guardaba mientras el celular estaba enviando otra cosa se quedaba esperando hasta un minuto. Ahora sale apenas termina el envío anterior.

## 2026.12.05 (5 de diciembre de 2026)

### Arreglos
- **Lectores.** Cuando un lector no se podía guardar (sistema sin activar, usuario repetido, zona ocupada), el error salía detrás de la ventana y parecía que se había guardado. Ahora sale dentro de la ventana. Si el administrador elige la manzana y se le olvida pulsar «Agregar», se agrega sola al guardar.
- **Versión nueva de la app.** El navegador seguía con la versión vieja hasta que alguien recargaba a mano. Ahora la busca sola y muestra «Hay una versión nueva de UndreoCol · Actualizar». No recarga por su cuenta, para no borrar lo que se esté escribiendo.

### Nuevo
- **Centro de control en mi panel de licencias.** Veo todos los acueductos en una sola pantalla que se actualiza sola. Cada PC avisa cada 10 minutos que está vivo, con su estado técnico y tres números: suscriptores, lectores activos y lecturas del mes, nunca nombres ni datos personales. Así veo problemas de licencia, conexión, copias, disco o versión antes de que el acueducto me llame.
- **Crear zonas al agregar un lector.** En «Agregar lector» hay un botón para escribir una zona nueva (sector, zona, manzana y barrio) sin salir del formulario. Viene sugerido el sector Limonar, en Soacha, Cundinamarca, pero se puede escribir cualquier otro.

### Arreglos
- En una instalación nueva aparecían zonas de ejemplo en indonesio, heredadas del programa original. Ya no hay zonas de ejemplo: solo las que cree el administrador. Cambié también otras etiquetas que habían quedado en indonesio.
- La portada que se abre al instalar no tenía cómo llegar al inicio de sesión. Ahora tiene un botón «Ingresar». El acceso directo del escritorio abre directo la pantalla de ingreso.
- La Ayuda del lector y del administrador quedó al día, y ya no dice «software libre»: UndreoCol es software propietario.

## 2026.11.29 (29 de noviembre de 2026)

### Nuevo
- **Enviar el recibo por WhatsApp o correo.** Si el suscriptor autorizó y ya tiene la lectura del mes, el lector ve el recibo (lecturas, consumo, valor, recargo si lo hay, fecha límite, medios de pago y teléfono del acueducto) y toca «Enviar por WhatsApp» o «Enviar por correo». Se abre WhatsApp o el correo con todo escrito y solo hay que tocar Enviar.
  - Sin señal también sirve: el valor se calcula en el celular con la misma fórmula del servidor, y el recibo avisa que se calculó así.
  - Si ya se envió, lo dice y pide confirmar para reenviar. Si el recibo ya está pagado, no ofrece enviarlo.
  - En la oficina queda constancia de cada envío: lector, canal, periodo, valor y el número o correo tapado a medias.

## 2026.11.25 (25 de noviembre de 2026)

### Nuevo
- **Autorización de datos del suscriptor (Ley 1581).** El lector toca «Pedir autorización y guardar contacto», lee un texto corto en voz alta y el suscriptor firma con el dedo, o autoriza de palabra delante de un testigo. Se guarda el celular o el correo.
  - Funciona sin señal y se envía sola después.
  - Queda guardado quién autorizó, cuándo, con qué lector y con qué versión del texto. El administrador puede retirar la autorización, y en ese caso se borran el celular y el correo.
  - El celular y el correo solo se guardan con autorización: no hay otra forma de escribirlos.

## Del 19 al 24 de noviembre de 2026 (2026.11.21 a 2026.11.24-2)

En esas primeras semanas salieron varias versiones seguidas. Las junto aquí por tema.

### Instalación y actualizaciones
- **Instalador para Windows como cualquier programa.** Un asistente en español con la licencia y la opción de restaurar. Trae todo lo necesario (PHP, Caddy, restic y Visual C++), así que no depende de descargas. El mismo archivo actualiza si UndreoCol ya está instalado. Deja accesos directos y un desinstalador que conserva los datos, y si se reinstala, recupera todo.
- **Conexión segura (https) en la red de la oficina**, con certificado propio. Con él, la app del lector abre aunque no haya señal.
- **Copias de seguridad cifradas** a una memoria USB y a Cloudflare R2, dos veces al día (1:00 p. m. y 4:30 p. m.). Se guardan las últimas 7 diarias y 4 semanales. Si fallan, aparece una alerta en el escritorio. La copia en internet es opcional.
- **Restaurar en un PC nuevo** y **actualizar sin perder datos**, con copia antes y vuelta atrás si algo falla.
- **Actualizaciones automáticas.** En Ajustes → Actualizaciones aparece cuando hay una versión nueva. Solo se instalan versiones firmadas por mí; un archivo alterado se descarta. También se puede dejar que se actualice sola de noche.
- En Windows, PHP no traía los certificados para conectarse por internet de forma segura, y la activación de la licencia habría fallado en un PC real. Ahora usa los del propio Windows.
- **Kit del técnico en USB**, con un menú para revisar el PC, instalar sin internet, activar la licencia, diagnosticar y reparar, imprimir el acta de entrega, conectar celulares y recoger un diagnóstico para soporte sin contraseñas.
- Publicar una versión ahora sube unos 26 MB en vez de 130. El instalador vive aparte y la página lo baja de ahí.

### Licencias
- **Licencia por suscripción.** Avisa 15 días antes de vencer, da 10 días de espera y después deja el sistema en solo consulta. Los datos nunca se borran.
- **Activación con correo y contraseña.** Desde mi panel de licencias creo cada acueducto y le entrego un correo y una contraseña. El acueducto los escribe al instalar, el PC queda activado y el administrador entra con esos mismos datos. La licencia se renueva sola, queda atada a ese PC y, para cambiar de PC, yo libero el anterior.
- **«¿Olvidó su contraseña?» que sí funciona.** El administrador me pide una contraseña nueva y la escribe con el correo en la pantalla de entrada. Antes mandaba un código por correo que nunca llegaba.
- Las contraseñas que entrego sirven hasta 24 horas después de usarlas por primera vez.
- Mi panel tiene verificación en dos pasos, muestra la salud de cada acueducto (versión, última copia, espacio en disco) y saca copia semanal de su propia base.
- Licencia para instalar sin internet: un archivo firmado por el tiempo contratado.

### Lecturas en la calle
- **La app del lector funciona sin señal.** El lector baja su ruta con señal, toma las lecturas sin cobertura y se envían solas cuando vuelve la conexión.
- **Ninguna lectura queda repetida**, aunque se envíe varias veces. Una lectura con error no frena a las demás, y nada se borra del celular hasta que el PC confirma que la recibió.
- **Las lecturas que chocan las decide la oficina.** Si ya había una lectura del suscriptor ese mes, la nueva no la reemplaza: el administrador escoge en Facturación → Conflictos de lecturas.
- **Foto obligatoria del medidor.** Sin foto no se guarda la lectura. La foto se comprime en el celular y sube después.
- **El celular sugiere el número del medidor** a partir de la foto, sin internet. Con fotos reales de campo acertó el 87 % de los rodillos, y cuando duda lo avisa. El lector siempre confirma. Hay botones para girar y enderezar la foto, porque en campo muchas salen de lado.
- **Conectar un celular con código QR.** En Registros → Conectar un celular sale un código para imprimir. El lector lo escanea y una guía le explica cómo instalar el certificado, con un botón para comprobar que quedó bien.
- Pantalla de Sincronización para el lector, con lo pendiente, lo rechazado y lo que está en revisión.
- La sesión del lector dura 12 horas sin actividad (antes era una hora, que no alcanzaba para una jornada sin señal).

### Oficina
- **Pagos en la oficina.** Se busca al suscriptor y se registra el pago con el medio (Nequi, Daviplata, transferencia y, si se quiere, efectivo), el número de comprobante, la fecha y un soporte. Se puede anular con motivo.
- El lector solo registra lecturas: quité sus pantallas de cobro, porque los pagos se hacen en la oficina.
- **Recibo a la medida de cada acueducto**: logo propio, nombre, NIT, teléfono, correo, página web, color, notas y firmante, con vista previa. Se imprimen 1, 2 o 4 por hoja carta. Cada recibo impreso conserva el formato con que salió.
- El informe mensual usa los datos del acueducto.

### Español y Colombia
- Toda la interfaz pasó a español: pesos colombianos, fechas y hora de Colombia, y palabras de aquí (suscriptor, lector, recibo, caja, sector, zona, manzana, barrio).
- Quité todo lo que venía del pueblo de Indonesia del programa original: mapa, zonas, directivos, teléfonos y membretes.
- Los números de WhatsApp se arreglan con el indicativo de Colombia (+57).
- **El nombre es UndreoCol**, con su logo, sus íconos y sus colores.

### Seguridad
- **Sin contraseñas por defecto.** El administrador y los lectores reciben una contraseña temporal que deben cambiar al entrar. El celular del lector ya no sirve como contraseña.
- Corregí 14 avisos de seguridad en librerías del servidor y de la aplicación.
- El logo del recibo solo lo guarda el servidor y no se aceptan archivos SVG.

### Arreglos
- Las lecturas tomadas después de las 7 de la noche quedaban con la fecha del día siguiente.
- Se podía corregir la lectura de un recibo ya pagado, y el pago quedaba descuadrado.
- Dos envíos al mismo tiempo de la misma lectura daban error en vez de un conflicto.
- Una cuenta desactivada no cerraba la sesión.
- Los ajustes de la instalación se guardaban mal y el sistema los ignoraba.

### Licencia del código
- UndreoCol pasó a ser software propietario mío, de uso por suscripción. Antes tenía licencia MIT. El aviso de PAMSIMAS, el programa del que partí, y los de otras librerías están en `THIRD-PARTY-NOTICES.md`.
