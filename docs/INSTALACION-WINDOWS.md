# Instalación de UndreoCol en el PC de la oficina (Windows)

Escribí esta guía para la persona que maneja la oficina del acueducto. No hace falta saber de computadores: basta con seguir los pasos en orden. La primera vez toma unos 40 minutos.

Al terminar va a tener esto:

- El sistema corre en un PC de la oficina (el "servidor") y arranca solo cuando se enciende.
- Los lectores usan sus celulares Android. En el barrio leen sin señal; al llegar al Wi‑Fi de la oficina, las lecturas se envían solas.
- Cada día se hace una copia de seguridad cifrada a una memoria USB y, si el acueducto quiere, también a internet (Cloudflare R2, gratis).
- Si el PC se daña, todo se recupera en otro PC con la copia y la hoja de claves (papel).

---

## 1. Antes de empezar (lista de cosas)

| Necesito | Detalle |
|---|---|
| PC de la oficina | Windows 10 u 11 de 64 bits, 4 GB de memoria o más, 5 GB libres. Debe quedar encendido en la jornada. |
| Wi‑Fi de la oficina | El PC y los celulares de los lectores deben conectarse al mismo Wi‑Fi (el PC mejor por cable). |
| Internet en el PC | Para instalar y activar la licencia, para la copia a internet y para que el sistema avise al proveedor que está en línea. Sin internet el sistema sigue funcionando. |
| Memoria USB | Cualquiera de 8 GB o más, solo para las copias. |
| Cuenta de Cloudflare | Gratis (se crea en el paso 5). Un correo del acueducto. |
| Acceso al router | Para reservar la dirección del PC (paso 2). Si no tiene la clave del router, pídala al proveedor de internet. |
| Una hoja de papel y esfero | Para anotar claves (paso 5). |

> Nunca instale esto en un PC que se use para cosas personales o que apaguen todos los días. Lo ideal es un PC solo para el acueducto.

---

## 2. Dirección fija del PC (muy importante)

Los celulares encuentran el sistema por una dirección, por ejemplo `https://192.168.1.50`. Si el router le cambia el número al PC, los celulares dejan de encontrarlo. Hay que evitarlo:

Opción A (recomendada): reservar la dirección en el router

1. En el PC, abra el menú Inicio, escriba `cmd` y Enter. Escriba `ipconfig /all` y Enter. Anote: *Dirección IPv4* (ej. 192.168.1.50) y *Dirección física* (ej. A4-BB-6D-12-34-56).
2. En un navegador entre al router (casi siempre `http://192.168.1.1`; la clave suele estar en una etiqueta debajo del router).
3. Busque una sección llamada *DHCP*, *Reserva de direcciones*, *Address reservation* o *Static lease*. Agregue una reserva con la dirección física y la IPv4 del PC.
4. Guarde y reinicie el PC.

Opción B: fijarla en Windows. Configuración → Red e Internet → (su Wi‑Fi o Ethernet) → Propiedades → *Asignación de IP* → Editar → Manual → IPv4 activado: ponga la misma IP, máscara `255.255.255.0`, puerta de enlace la del router, DNS `8.8.8.8`. Elija un número alto (ej. `.50`) para que no choque con otros equipos.

Por qué importa tanto: para el celular, cada dirección es un sitio distinto. Si la dirección del PC cambia, las lecturas que un celular tenga sin enviar quedan guardadas bajo la dirección vieja y no se envían a la nueva hasta que el PC vuelva a tener la de antes. No se pierden, pero quedan atascadas.

Si algún día cambia la dirección, vea la sección 9.

---

## 3. Instalar

1. Descargue el instalador `UndreoCol-Instalador.exe` desde la página de UndreoCol (botón *Descargar instalador*) o desde la página de versiones: <https://github.com/digita1web/Undreocol/releases>. Pesa unos 100 MB porque trae todo lo necesario: no necesita internet para instalar.
2. Haga doble clic en el archivo. Windows pedirá permiso de administrador: diga Sí.
   - Si aparece "Windows protegió su PC": clic en *Más información* → *Ejecutar de todas formas*. Es normal en programas nuevos; descárguelo solo de la página oficial.
   - Si aparece "El Control Inteligente de Aplicaciones bloqueó una aplicación que podría no ser segura" (solo tiene el botón *De acuerdo*): es una protección de Windows 11 que bloquea los programas sin firma digital, y este instalador todavía no la tiene. Para instalar hay que desactivarla:
     1. Inicio → escriba Seguridad de Windows y ábrala.
     2. Control de aplicaciones y navegador → Configuración de Control inteligente de aplicaciones.
     3. Elija Desactivado.
     4. Abra de nuevo el instalador (saldrá el aviso anterior: *Más información* → *Ejecutar de todas formas*).

     Con Windows actualizado (desde la actualización de abril de 2026) se puede volver a encender en la misma pantalla; en un Windows viejo, apagarla es definitivo hasta reinstalar Windows. Pida permiso al acueducto antes de hacerlo. Puede volver a encenderla después de instalar, pero entonces Windows podría bloquear los programas internos del sistema (PHP, Caddy, restic): compruebe que el sistema abre después de reiniciar el PC.
3. Siga el asistente:
   1. Bienvenida → *Siguiente*.
   2. Licencia: lea los términos, elija *Acepto* → *Siguiente*.
   3. Licencia del acueducto: escriba el correo y la contraseña del acueducto que yo le entregué (el PC necesita internet solo en este paso). Así el sistema queda activado en este PC y el administrador entra con ese mismo correo y esa contraseña (al primer ingreso le pide cambiarla). Si no los tiene a mano o no hay internet, déjelos vacíos: el sistema quedará en *solo consulta* hasta activarlo en *Ajustes → Licencia*. Si le enviaron una clave (empieza por `UNDREOCOL1.`), péguela en el tercer campo. Deje marcado Instalación nueva. → *Instalar*.
4. Espere entre 5 y 10 minutos. Se abre una ventana negra con el avance (*Paso 1 de 7 … Paso 7 de 7*): no la cierre.
5. Al terminar, el asistente dice "UndreoCol quedó listo" y deja en su escritorio el archivo «UndreoCol - datos de acceso» con:
   - la dirección (ej. `https://192.168.1.50`),
   - el usuario `admin` y una contraseña temporal: anótela en papel; el sistema pide cambiarla al entrar. Después borre ese archivo.
   - la huella del certificado (un código largo con dos puntos), para comprobar el certificado en los celulares.
6. Quedan accesos directos en el escritorio (UndreoCol) y en el menú Inicio → UndreoCol: *Abrir UndreoCol*, *Estado del sistema*, *Hacer una copia de seguridad ahora*, *Configurar copias de seguridad*, *Mostrar claves de las copias*, *Cambiar la dirección del PC*, *Restaurar desde una copia*, *Guía* y *Desinstalar*.
7. Siga con las copias de seguridad (paso 5): menú Inicio → UndreoCol → Configurar copias de seguridad.

Si algo falla: el asistente lo dice y no deja nada a medias que estorbe; vuelva a ejecutarlo. El detalle queda en `C:\UndreoCol\datos\logs\instalacion.log`.

Para técnicos (opcional): instalación sin ventanas con `UndreoCol-Instalador.exe /S /CORREO=tesoreria@acueducto.co /CONTRASENA=xxxx-xxxx-xxxx` (o `/CLAVE=UNDREOCOL1....`). También existe el paquete `.zip` con `INSTALAR.bat` (el mismo proceso, en una ventana de texto).

Qué se creó en el PC

| Carpeta | Contenido | ¿Se puede borrar? |
|---|---|---|
| `C:\UndreoCol\app` | El programa | Se reemplaza al actualizar |
| `C:\UndreoCol\datos` | La base de datos, las fotos de los medidores, los soportes de pago, los logos y el certificado | **NUNCA** |
| `C:\UndreoCol\herramientas` | PHP, Caddy, restic, cloudflared | No |

Guarde el instalador `.exe` por si hay que reinstalar.

---

## 4. Primer ingreso

1. En el PC, abra Chrome o Edge y entre a la dirección (ej. `https://192.168.1.50`). No debe salir ninguna advertencia de seguridad.
2. Ingrese a *Administración* con `admin` y la contraseña temporal. El sistema le pedirá crear su propia contraseña. Anótela en la hoja de claves.
3. En *Ajustes* configure: nombre del acueducto, NIT, ciudad, firmante, valor del m³, día de vencimiento y recargo por mora.

---

## 5. Copias de seguridad (no se salte este paso)

Sin copias, si el PC se daña o lo roban se pierde todo. La USB es obligatoria. Cloudflare R2 (la nube) es opcional pero recomendada: protege también si se roban el PC y la USB juntos, o si hay un incendio. Si el acueducto no tiene cuenta (por ejemplo, porque Cloudflare pide una tarjeta), salte la sección 5.2 y responda n cuando la configuración pregunte por la nube. Se puede agregar después, ejecutando de nuevo *Configurar copias de seguridad*.

> En ese caso, lleve una segunda USB cada semana a la casa de un miembro de la junta (copie en ella la carpeta de la USB `UNDREOCOL`). Así hay una copia fuera de la oficina.

### 5.1 Preparar la memoria USB

1. Conéctela. En el Explorador de archivos, clic derecho sobre la USB → *Cambiar nombre* → escriba exactamente UNDREOCOL.
2. Déjela conectada. (Si algún día la quita, la copia a internet sigue funcionando, pero la de USB se salta ese día.)

### 5.2 Crear la cuenta y el "bucket" de Cloudflare R2 (gratis, opcional)

La cuenta es del acueducto, con su correo, no mía: las copias son suyas. Van cifradas, así que nadie en Cloudflare puede leerlas.

El plan gratuito da 10 GB, de sobra para un acueducto pequeño. Cloudflare puede pedir una tarjeta para activar R2; mientras no pase de 10 GB no cobra.

1. Entre a <https://dash.cloudflare.com/sign-up> y cree la cuenta con el correo del acueducto. Confirme el correo.
2. En el menú izquierdo: R2 Object Storage → *Activar / Get started* (acepte el plan gratuito).
3. Create bucket → nombre: `undreocol-copias` → Create bucket.
4. En la página principal de R2 busque Account ID (32 letras y números) y anótelo.
5. Clic en Manage R2 API Tokens (o *API* → *Manage API tokens*) → Create API token:
   - Permisos: Object Read & Write,
   - Bucket: solo `undreocol-copias`,
   - Create.
6. Cloudflare muestra Access Key ID y Secret Access Key. El secreto se muestra una sola vez: anótelo de inmediato en la hoja de claves.

### 5.3 Configurar en el PC

1. Doble clic en CONFIGURAR-COPIAS.bat (permiso de administrador: Sí).
2. Responda: nombre de la USB (Enter si es `UNDREOCOL`) y si quiere copia en la nube (*s* o *n*). Si responde *s*: Account ID, nombre del bucket (Enter si es `undreocol-copias`), Access Key ID y Secret Access Key (el secreto no se ve al escribirlo).
3. El programa prueba los destinos (debe decir *Funciona* en cada uno).
4. Muestra una clave de cifrado de 24 caracteres: escríbala en papel en ese momento. Con ella se abren las copias; sin ella nadie puede recuperarlas, ni siquiera yo.
5. Quedan programadas dos copias todos los días: a la 1:00 p. m. y a las 4:30 p. m. (antes del cierre de la oficina, para no perder las lecturas de la tarde). Si el PC está apagado a esa hora, la copia se hace al encenderlo.

### 5.4 La hoja de claves (en papel, en la oficina)

Imprima o copie la hoja del Anexo B. Guárdela en la oficina, bajo llave (o una copia con una persona de confianza de la junta). No la guarde en este PC, ni en WhatsApp, ni en el correo.

> Las claves de las copias no están en el código, ni en GitHub, ni en la memoria USB. Solo están en el PC (en un archivo que solo lee el administrador de Windows) y en su hoja de papel.

Para ver otra vez la clave: MOSTRAR-CLAVES.bat.

### 5.5 Cómo saber que las copias funcionan

- Doble clic en COPIA-AHORA.bat para hacer una copia en el momento. Debe terminar con "Copia terminada sin problemas".
- ESTADO.bat muestra cuándo fue la última copia a USB y a internet.
- Si las copias fallan o se atrasan más de 36 horas, aparece en el Escritorio un archivo ALERTA-COPIAS-UNDREOCOL.txt. Si lo ve, conecte la USB, revise internet y ejecute COPIA-AHORA.bat.
- Se guardan las últimas 7 copias diarias y 4 semanales; las más viejas se borran solas.
- Una vez al año (o al cambiar de PC) pruebe restaurar (paso 10) en otro PC. Una copia que nunca se probó no es una garantía.

---

## 6. Los celulares de los lectores (Android)

Cada celular debe hacer esto una sola vez, conectado al Wi‑Fi de la oficina y con una carga de batería razonable. Tarda unos minutos. El celular debe tener bloqueo de pantalla (PIN, patrón o huella): Android lo exige para instalar certificados.

### 6.0 Con la app de Android (la forma recomendada)

La app es la misma para todos los acueductos y **no hay que instalar ningún certificado a mano**: el código QR le da a la app todo lo que necesita.

1. En el celular, abra la página <https://digita1web.github.io/Undreocol/> y, en la tarjeta de **Android**, toque **Descargar app (.apk)**. Debajo del botón aparece la huella SHA‑256 del archivo: puede compararla con la que muestra *Registros → Conectar un celular* en el PC.
2. Abra el archivo descargado. Android pedirá permitir «instalar apps desconocidas» para el navegador: acepte solo para esta instalación. Al terminar, aparece el ícono de UndreoCol (el símbolo verde).
3. En el PC, como administrador: *Registros → Lectores →* el nombre del lector *→ Conectar celular (QR)*. El código vale 15 minutos y sirve una sola vez; no lleva contraseñas.
4. En el celular, con el Wi‑Fi de la oficina, abra la app y escanee el código. La app comprueba que el certificado del PC sea exactamente el del código y lo guarda; desde ese momento solo confía en él.
5. Entre con su usuario y la contraseña temporal, cree su contraseña y deje que descargue la ruta (con el Wi‑Fi de la oficina). El lector de fotos (OCR) ya viene dentro de la app: no se descarga nada más. Cuando en *Lectura* aparecen los suscriptores, está lista.
6. Para actualizar la app, se instala el APK nuevo encima del anterior (la firma es la misma): no se pierde nada.

Si el celular cambia de acueducto, use *Conectar de nuevo con un código QR* en la app. **Antes**, el lector debe haber enviado todas sus lecturas («Al día»).

### 6.1 Con el navegador (Chrome) y el código QR (la alternativa)

1. En el PC, entre a UndreoCol como administrador → Registros → Conectar un celular. Aparece un código QR grande. Puede imprimirlo y pegarlo en la oficina.
2. El lector, con el celular en el Wi‑Fi de la oficina, abre la cámara y apunta al código. Toca el enlace que aparece (`http://IP/conectar`).
3. Se abre una guía en el celular con tres pasos:
   1. Descargar certificado: un botón.
   2. Instalarlo: la guía explica cómo hacerlo en ese celular. Lo más fácil es abrir *Ajustes*, tocar la lupa y escribir certificado. Luego toca Comprobar, y la guía dice «✔ Listo» cuando quedó bien instalado.
   3. Abrir UndreoCol: entra con su usuario y su contraseña temporal, crea su contraseña y toca «Instalar app». Queda el ícono en el celular.
4. Con el Wi‑Fi de la oficina, deje que descargue la ruta y el lector de fotos (OCR, unos 8,5 MB). Cuando en la pantalla de *Lectura* aparecen los suscriptores, está lista.

### 6.2 Si la guía no funciona: a mano

1. Abra Chrome y escriba, con http (sin la s): `http://192.168.1.50/ca.crt` (use la IP de su PC). Se descarga el archivo `UndreoCol-CA.crt`.
2. Abra Ajustes, busque «certificado», o vaya a *Seguridad y privacidad* → *Más seguridad y privacidad* → *Cifrado y credenciales* → Instalar un certificado → Certificado de CA. En Samsung: *Seguridad y privacidad* → *Otros ajustes de seguridad* → *Instalar desde almacenamiento*.
3. Android avisa «Su red puede ser monitoreada». Es normal: toque Instalar de todos modos. Elija `UndreoCol-CA.crt` de *Descargas* y confirme con su PIN o huella.
4. (Recomendado) Compruebe la huella: en *Cifrado y credenciales* → *Credenciales de usuario* → `Caddy Local Authority`, compare la huella SHA-256 con la del archivo «UndreoCol - datos de acceso». Deben ser iguales; si no, no la use y avise.
5. Entre a `https://192.168.1.50`. No debe aparecer ninguna advertencia. Menú de Chrome (⋮) → Agregar a la pantalla principal.

### 6.3 Comprobar que abre sin señal (hágalo con cada celular)

1. Con la app ya abierta una vez (6.1), active el modo avión (y apague el Wi‑Fi).
2. Cierre la app por completo (deslícela fuera de las recientes) y vuelva a abrirla desde el ícono.
3. Debe abrir, mostrar la ruta y decir "Sin conexión". Registre una lectura de prueba con foto: queda "por enviar".
4. Desactive el modo avión y conéctese al Wi‑Fi de la oficina: en un minuto debe decir "Al día".
5. Si en el paso 3 sale "No hay conexión a internet" (el dinosaurio de Chrome), el certificado no está bien instalado o abrió la dirección con `http`: repita 6.1 (o 6.2).

> Entrar (iniciar sesión) sí necesita conexión al Wi‑Fi de la oficina (o a los datos móviles, si el acueducto los tiene); hágalo antes de salir a la ruta. iPhone: no cubierto en esta guía.

### 6.4 Con datos móviles (opcional; lo activo yo)

Si el acueducto lo contrata, los lectores pueden sincronizar desde la calle, sin estar en el Wi‑Fi de la oficina.

- **No hay que hacer nada en el PC ni abrir puertos en el router.** Yo activo «Acceso por internet» en mi panel; el PC recibe su dirección (por ejemplo `limonar.undreocol.com`) y su conexión segura al conectarse a internet (en unos 10 minutos) y la instala solo.
- Los códigos QR que genere después ya traen esa dirección y **no necesitan certificado**. Los celulares que ya estaban conectados por el Wi‑Fi de la oficina se pasan con *Conectar de nuevo con un código QR*.
- Por internet solo pasa lo que usa el celular del lector. El panel del administrador, la página web y las fotos del sistema **no** se pueden abrir desde afuera: solo desde la oficina.
- Para saber si está funcionando, en el PC ejecute `ESTADO.bat`: dice si el túnel está en marcha y si el aviso al proveedor llega. Si el sistema no logra avisar, dice por qué.
- Si el acueducto deja de contratarlo, o la cuenta se suspende, el acceso se corta solo.

---

## 7. Uso diario

- El PC debe estar encendido en la jornada. Si hay un corte de luz, al volver la energía el sistema arranca solo (no hace falta iniciar sesión en Windows).
- Windows puede reiniciarse solo por actualizaciones: no pasa nada, el sistema vuelve a arrancar.
- ESTADO.bat (doble clic) revisa que todo esté bien.
- No instale otro servidor web (IIS, XAMPP, etc.) en este PC: usan los mismos puertos (80 y 443).

---

## 8. Actualizar a una versión nueva (sin perder datos)

### 8.1 Desde el sistema (lo normal, sin descargar nada)

1. Cuando publico una versión nueva, en Ajustes → Actualizaciones aparece «Hay una versión nueva» con lo que trae. El sistema revisa solo cada 6 horas, o cuando usted pulsa «Buscar ahora».
2. Pulse «Descargar versión nueva». Sale una barra con el porcentaje y el tiempo que falta. Si se va el internet o cierra la ventana, no pasa nada: cuando vuelva, sigue donde iba. Al terminar, el sistema revisa que el archivo sea el mío y que no esté dañado.
3. Avise a los lectores que no envíen lecturas por unos minutos y pulse «Instalar ahora». Empieza de inmediato y en la pantalla va mostrando cada paso hasta decir «¡Listo!». Mientras tanto el sistema puede quedar sin servicio unos minutos.
4. Por dentro hace lo mismo que el instalador (puntos 2 a 4 de abajo): copia de seguridad antes, cambio del programa y revisión de los datos. Si algo falla, vuelve solo a la versión anterior.
5. Si quiere, marque «Actualizar sola de noche» para que se instale entre la 1:00 y las 4:59 a. m., si el PC está encendido. Si una actualización nocturna falla, no se reintenta sola: lo verá en Ajustes.

Solo se instalan versiones firmadas por mí. Si alguien alterara el archivo, el sistema lo descarta. Se necesita internet solo para descargar (unos 25 MB).

### 8.2 Con el instalador (si el PC no tiene internet, o versiones anteriores a la de las actualizaciones automáticas)

1. Descargue el `UndreoCol-Instalador.exe` nuevo y ábralo. El asistente detecta que UndreoCol ya está instalado y dice que lo va a actualizar: *Siguiente* → *Instalar*. (Con el paquete `.zip`, el equivalente es ACTUALIZAR.bat.)
2. El programa, solo: hace una copia cifrada previa, hace otra copia local de la base, cambia el programa (sin tocar `datos`), aplica los cambios a la base y comprueba que los datos son los mismos.
3. Si algo falla, vuelve a la versión anterior solo y se lo dice. Si la copia previa no se puede hacer, no actualiza.
4. La versión anterior queda en `C:\UndreoCol\app.anterior-…` por si hace falta.

Nunca se borran las fotos ni la base al actualizar.

### Desinstalar

Menú Inicio → UndreoCol → Desinstalar UndreoCol, o *Configuración → Aplicaciones → UndreoCol → Desinstalar*. El desinstalador pregunta si borra también los datos: la respuesta recomendada es No. Así la base, las fotos, la licencia y la configuración quedan en `C:\UndreoCol\datos`, y si vuelve a instalar UndreoCol en este PC, los recupera todos (misma contraseña, misma dirección y mismo certificado para los celulares). Borrar los datos pide una segunda confirmación y no tiene vuelta atrás sin una copia de seguridad.

---

## 9. Si cambia la dirección del PC

ESTADO.bat le avisa si la dirección del PC ya no es la configurada.

1. Lo recomendado: devolverle al PC su dirección de antes. Reserve esa dirección en el router (sección 2, opción A) o fíjela en Windows (opción B) y reinicie el PC. Así no hay que cambiar nada en UndreoCol ni en los celulares, y las lecturas pendientes se envían solas.
2. Solo si eso no es posible (por ejemplo, cambiaron el router y la red ahora es otra): primero, cada lector abre la app con conexión y espera a ver "Al día" en *Sincronización*. Después ejecute CAMBIAR-IP.bat, que le pedirá confirmarlo. Por último, en cada celular abra la dirección nueva y vuelva a *Agregar a la pantalla de inicio*. El certificado sigue sirviendo.

---

## 10. Restaurar en un PC nuevo (o después de un daño)

Necesita: el PC nuevo con internet, la hoja de claves y la USB de copias (o los datos de Cloudflare R2).

1. Repita los pasos 1–2 de esta guía en el PC nuevo y póngale la misma dirección del PC anterior: así los celulares no notan el cambio y las lecturas que tengan pendientes se envían solas (sección 9). Si la dirección es otra, la restauración le avisa y le pide confirmar.
2. Extraiga el paquete y ejecute INSTALAR.bat → escriba 2 (restaurar).
3. Elija de dónde: 1 USB (conéctela) o 2 Cloudflare R2 (escriba el Account ID, bucket, Access Key ID y Secret de la hoja).
4. Escriba la clave de cifrado de la hoja.
5. El programa recupera la base, las fotos, la configuración y el mismo certificado (por eso los celulares no necesitan reinstalarlo), y compara cifras: debe decir "Los datos restaurados coinciden con los de la copia".
6. Ejecute CONFIGURAR-COPIAS.bat para dejar de nuevo las copias diarias.
7. Entre al sistema, revise suscriptores y abra la foto de una lectura.

Para volver a una copia vieja en el mismo PC: RESTAURAR.bat. Los datos actuales no se borran, se guardan en `datos\anterior-…`.

---

## 11. Problemas frecuentes

| Qué pasa | Qué hacer |
|---|---|
| Los celulares no abren la dirección | En el PC: ESTADO.bat. Si dice que la IP cambió: CAMBIAR-IP.bat. Si el servidor no corre: reinicie el PC. |
| Chrome dice "La conexión no es privada" | Certificado sin instalar en ese celular (6.1), o se abrió `http://` en vez de `https://`. |
| "Sin conexión" y la app no abre | Es lo que debe pasar con el certificado instalado: abre y dice "Sin conexión". Si no abre, 6.1/6.2. |
| Archivo ALERTA-COPIAS en el Escritorio | Conecte la USB, revise internet, COPIA-AHORA.bat. |
| El instalador dice "el puerto 80/443 ya lo usa otro programa" | Hay otro servidor web en el PC; ciérrelo o use otro PC. |
| Olvidé la contraseña del administrador | Avise a quien instaló el sistema (no se puede ver; se restablece). |
| Se perdió la hoja de claves | Haga MOSTRAR-CLAVES.bat en el PC (mientras funcione) y haga una hoja nueva hoy. Sin PC y sin hoja, las copias cifradas no se pueden abrir. |

Registros para quien da soporte: `C:\UndreoCol\datos\logs` (`instalacion.log`, `copias.log`, `servidor.log`, `caddy.err.log`).

---

## Anexo A — Lista de verificación manual (para quien instala, en el PC real)

Los scripts de Windows los probé completos en Linux y el instalador ya corrió en una máquina virtual con Windows 10, pero todavía falta la revisión completa en un PC de oficina real. Marque cada punto y anote lo que falle, junto con el archivo de `datos\logs` que corresponda.

Instalador `.exe`
- [ ] Doble clic en `UndreoCol-Instalador.exe`: pide administrador; el asistente en español muestra el logo; *Siguiente* queda desactivado hasta elegir *Acepto*.
- [ ] Con el correo y la contraseña del acueducto, *Ajustes → Licencia* dice *Vigente* y muestra la cuenta; el administrador entra con ese correo.
- [ ] Un correo sin @ se rechaza con un aviso; una clave que no empieza por `UNDREOCOL1.` también.
- [ ] Termina en "UndreoCol quedó listo"; en el escritorio aparece «UndreoCol - datos de acceso» con la dirección y la contraseña temporal.
- [ ] Los accesos directos del menú Inicio → UndreoCol abren lo que dicen; el del escritorio abre el navegador en `https://IP`.
- [ ] *Configuración → Aplicaciones* muestra UndreoCol (editor: Mateo Castro, versión correcta).
- [ ] Volver a abrir el mismo `.exe` ofrece actualizar (no reinstalar) y termina sin perder datos.
- [ ] Desinstalar respondiendo *No* a borrar datos: el programa se quita y `C:\UndreoCol\datos` queda. Instalar de nuevo recupera todo (el administrador entra con su contraseña de siempre).
- [ ] Si SmartScreen muestra "Windows protegió su PC", *Más información → Ejecutar de todas formas* funciona.
- [ ] Control Inteligente de Aplicaciones (Seguridad de Windows → Control de aplicaciones y navegador): anotar si estaba *Activado*, *Evaluación* o *Desactivado*. Si bloqueó el instalador (pasó el 2026-11-27 en el primer PC Windows real), desactivarlo, instalar y anotar si después bloquea algo más: `php-cgi.exe`, `caddy.exe`, `restic.exe`, los `.ps1` o las tareas programadas. Si se puede, volver a encenderlo, reiniciar y anotar si el sistema sigue abriendo.

Instalación
- [ ] `INSTALAR.bat` → 1: pide administrador, termina en LISTO, sin errores rojos.
- [ ] `C:\UndreoCol\herramientas\php\php.exe -v` muestra PHP 8.4.28 y `php -m` incluye curl, gd, mbstring, openssl, pdo_sqlite, sqlite3.
- [ ] Hay 2 procesos `php-cgi.exe` (PC de 4 GB; 3 con hasta 9 GB, 4 con más) y 1 `caddy.exe` (Administrador de tareas → Detalles). La cantidad sale en `C:\UndreoCol\datos\logs\servidor.log` («php-cgi: N procesos»).
- [ ] Programador de tareas: existe UndreoCol - Servidor (al iniciar el sistema, usuario SYSTEM, "Ejecutándose") y, tras configurar copias, UndreoCol - Copia diaria.
- [ ] **Túnel de Cloudflare** (necesita un túnel real creado con `scripts/cloudflare/tunel_acueducto.py crear <acueducto> --salida archivo`): instalar con `/TOKENTUNEL=<token> /URLPUBLICA=https://<acueducto>.undreocol.com` (o ejecutar `TUNEL.bat` en un PC ya instalado). `Get-Service Cloudflared` debe decir *Running* y *Automatic (Delayed Start)*; `sc.exe qc Cloudflared` debe mostrar `tunnel --no-autoupdate --protocol http2 run --token …`; desde un celular con **datos móviles** (sin Wi‑Fi) `https://<acueducto>.undreocol.com/api/health` responde `"status":"ok"`; matar `cloudflared.exe` en el Administrador de tareas y comprobar que el servicio lo vuelve a levantar; reiniciar el PC y comprobar que vuelve solo. `ACTUALIZAR.bat` con una versión nueva de cloudflared no debe perder el servicio. Anotar si el antivirus o el Control Inteligente de Aplicaciones bloquea `cloudflared.exe`. Desinstalar debe quitar el servicio (`Get-Service Cloudflared` ya no existe).
- [ ] Reiniciar el PC sin iniciar sesión en Windows: pasados 2 minutos, desde otro equipo `https://IP/api/health` responde `"status":"ok"`.
- [ ] Firewall: la regla "UndreoCol HTTPS (red privada)" existe y está solo en perfil Privado. Con la red en Pública, otro equipo no entra.
- [ ] El navegador del propio PC abre `https://IP` sin advertencia (el instalador agrega la CA al PC).
- [ ] Pantallas de login, inicio, suscriptores; crear un suscriptor; imprimir un recibo (PDF con logo; usa gd).
- [ ] `http://IP/ca.crt` se descarga; `https://IP/api/health` por HTTP/2 (Chrome → F12 → Red → Protocolo `h2`).
- [ ] Mientras un celular sincroniza varias lecturas con foto, cierre un `php-cgi.exe` en el Administrador de tareas: la sincronización termina sin error (Caddy reintenta con otro proceso) y en 1–2 s vuelve a haber la misma cantidad de procesos.
- [ ] `datos\logs\instalacion.log` termina con "El servidor responde por HTTPS en la dirección de los celulares" (la prueba en Windows usa otra rama del código que la de Linux).

Celulares (Android gama baja, mínimo 2 modelos distintos)
- [ ] Con el código QR de *Conectar un celular*: la cámara abre la guía; «Comprobar» dice ✔ después de instalar el certificado; «Instalar app» deja el ícono. Chrome abre `https://IP` sin advertencia.
- [ ] 6.3 completo: modo avión → cerrar la app → reabrir → abre y dice "Sin conexión"; lectura con foto en cola; al volver el Wi‑Fi pasa a "Al día" y el administrador ve la foto.
- [ ] El OCR descargó (8,5 MB) y sugiere un número con una foto real de un medidor.
- [ ] Tomar una foto con la cámara desde la app instalada funciona.
- [ ] En Escanear, la cámara abre dentro de la app con el círculo guía: se pone rojo de lejos o con poca luz, verde con el medidor bien encuadrado, y en verde toma la foto sola.

Copias y restauración
- [ ] `CONFIGURAR-COPIAS.bat`: *Funciona* en USB y R2; se ve el repositorio creado en el bucket de R2 (archivos `config`, `data/`, `keys/`).
- [ ] `COPIA-AHORA.bat` termina sin problemas; `ESTADO.bat` muestra las dos copias de hace pocos minutos. Con la USB desconectada: la copia de R2 sigue, la de USB se salta y avisa.
- [ ] Desconectar internet y ejecutar `COPIA-AHORA.bat`: termina en pocos segundos (no queda colgado) y deja el archivo de alerta si pasan más de 36 h.
- [ ] La carpeta `datos\copia-temporal` no existe después de la copia.
- [ ] En otro PC (o una máquina virtual con Windows): restaurar (sección 10); cifras iguales; el administrador entra con su contraseña; se abre una foto vieja; el celular entra sin reinstalar el certificado.
- [ ] Actualizar (sección 8) con un paquete de la misma versión: termina "ACTUALIZACIÓN TERMINADA" y los datos siguen.
- [ ] Actualización automática (sección 8.1): en *Ajustes → Actualizaciones* aparece la versión nueva; «Actualizar ahora» la instala en menos de 15 minutos; el resultado dice que quedó bien y los datos siguen. En el *Programador de tareas* existe «UndreoCol - Actualizaciones» (cada 10 minutos, cuenta SYSTEM).
- [ ] HTTPS desde PHP en Windows: activar la licencia con correo y contraseña y *Buscar ahora* en Actualizaciones funcionan (si fallaran con «SSL certificate», revisar `HttpSalida` y los certificados de Windows).

---

## Anexo B — Hoja de claves (imprimir, completar a mano y guardar bajo llave)

```
UNDREOCOL — HOJA DE CLAVES                    Acueducto: ____________________
Fecha: ____ / ____ / ______                   Completó: ______________________

1. CLAVE DE CIFRADO DE LAS COPIAS (24 caracteres)
   __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __ __
   (sin ella las copias NO se pueden abrir, ni siquiera yo)

2. CLOUDFLARE R2
   Correo de la cuenta: ________________________________________________
   Clave de esa cuenta: ________________________________________________
   Account ID:          ________________________________________________
   Bucket:              undreocol-copias
   Access Key ID:       ________________________________________________
   Secret Access Key:   ________________________________________________

3. SISTEMA
   Dirección:           https://____ . ____ . ____ . ____
   Usuario administrador: admin     Contraseña: ____________________________
   Huella del certificado (SHA-256, primeros 16 pares):
   ____ : ____ : ____ : ____ : ____ : ____ : ____ : ____ : ...

4. ROUTER
   Dirección del router: ____________   Usuario: ________   Clave: ________

5. WINDOWS del PC del servidor
   Usuario: ____________________   Clave: ____________________

Guardada en: ________________________   Copia con (nombre): ______________
Revisar y actualizar cada vez que cambie una clave.
```

## Licencia: activar, renovar y cambiar de PC

- **Activar:** en la instalación, o después en *Ajustes → Licencia → Activar este PC*, con el correo y la contraseña que yo le entregué. Se necesita internet solo en ese momento.
- **Renovar:** no hay que hacer nada. Cuando renuevo la suscripción, el sistema recibe la licencia nueva solo (al abrir el sistema y en la copia diaria). Para traerla de inmediato: *Ajustes → Licencia → Actualizar licencia ahora*. Sin internet todo sigue funcionando con la licencia que ya tiene.
- **¿Olvidó la contraseña del administrador?** Pídame una contraseña nueva. En la pantalla de entrada pulse **«¿Olvidó su contraseña?»**, escriba el correo del acueducto y esa contraseña, y pulse *Recuperar acceso*. Después entre con ellos: el sistema le pedirá crear una propia. Los lectores que olviden la suya se la piden al administrador.
- **Las contraseñas que yo entrego** sirven hasta 24 horas después de usarlas por primera vez.
- **El sistema avisa que está en línea.** Cada 10 minutos, y mientras alguien lo usa, el PC le dice a mi panel que está encendido (versión, estado de las copias y espacio en disco; nunca datos de los suscriptores). Si el panel marca «Sin conexión» y el PC sí tiene internet, ejecute `ESTADO.bat`: dice por qué no pudo avisar.
- **Una cuenta, un PC:** la licencia queda atada a este PC. Si copia la base a otro PC, allá queda en *solo consulta* («Es de otro PC»).
- **Cambiar de PC** (PC nuevo, Windows reinstalado o restauración desde una copia): pídame que «libere» el PC viejo en mi panel y le entregue una contraseña nueva; con ella y el mismo correo se activa el PC nuevo (en el instalador o en *Ajustes → Licencia*).
