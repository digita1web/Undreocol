# Auditoría de calidad: conexión del celular con la app (APK) — 9 de diciembre de 2026

Revisé con rigor lo que se construyó hoy: el emparejamiento del celular del lector con un código QR, la app (APK) y las descargas del PC. Además corrí otra vez **toda** la suite anterior para comprobar que nada de lo que ya funcionaba se rompió.

## En pocas palabras

- **74 pruebas de navegador, todas en verde** (57 anteriores + A7 + 16 nuevas). Cero fallas.
- **167 pruebas del servidor, todas en verde** (eran 155; sumé 12 del emparejamiento).
- **26 comprobaciones del código de seguridad del APK, todas en verde**, contra dos servidores Caddy reales.
- Encontré **1 falla real de diseño** (la corregí antes de entregar) y varios problemas de armado del APK.
- **Lo que no pude probar:** un celular Android real, y una revisión de seguridad hecha por otra persona. Mientras no se hagan, no recomiendo repartir la app.

## Cómo lo hice

1. **Un Caddy de verdad.** La suite levanta un Caddy con la plantilla real de producción (`Caddyfile.plantilla`), su autoridad certificadora interna y la IP privada del equipo. El navegador habla HTTPS auténtico, no una simulación.
2. **El celular se simula en el navegador.** Se le inyecta `window.Capacitor` con el plugin nativo «Confianza» falso. Así se prueba todo lo demás: pantalla de emparejamiento, errores, límites.
3. **El código nativo se prueba aparte, en la JVM.** La lógica de confianza (`ConfianzaNucleo.java`) no depende de Android, así que `movil/pruebas/probar_confianza.sh` la corre contra **dos** Caddy con CA distintas y comprueba los casos de ataque.
4. **Regresión completa** de las suites A a L con la misma base.

## Falla real encontrada

| # | Gravedad | Qué pasaba | Corrección | Prueba que la vigila |
|---|---|---|---|---|
| 1 | Alta (habría dejado sin entrar a los lectores) | Un lector con contraseña temporal que entraba por QR quedaba **encerrado**: el sistema le exige «la contraseña actual» para cambiarla, pero él nunca la supo. | Al canjear el código se apaga el cambio obligatorio. La credencial de ese celular es su sesión, y el administrador puede anularla con un código nuevo o restableciendo la contraseña. | `PairingCodeTest::pairing_does_not_lock_the_reader…` |

## Qué se comprobó (y pasa)

**Descargas por la red local (M1–M4, M13)**
- `/conectar`, `/ca.crt` y `/app.apk` salen con el tipo y el contenido correctos; `/app.apk` sale idéntico byte a byte.
- La huella del certificado que da el servidor es la del certificado que de verdad sirve Caddy.
- Sin certificado en el servidor no se emite código (409) y el aviso es claro.
- La guía del celular marca ✔ **sola** cuando el celular confía en el certificado, y no lo marca cuando no.

**QR y código (M5–M7, M14, M15)**
- El QR de pantalla **se decodifica** y es exactamente el texto de respaldo; no lleva contraseñas.
- Un código nuevo anula el anterior. Con «localhost» o http el modal no pide ningún código.
- Diez códigos malos seguidos dan 429. El QR del wifi escapa bien `; , : " \`.

**Pantalla del celular (M8–M12)**
- Pegar el código empareja, guarda el servidor y entra al lector; al reabrir ya no pide emparejar.
- Un código usado da un error claro, borra lo guardado y deja reintentar.
- **Una huella que no coincide no conecta y no gasta el código.**
- Se rechazan textos de otra cosa, direcciones de internet, http, usuario@host y huellas o códigos cortos.
- En el navegador normal (la PWA) nada cambió.

**Descargas seguras (M2)**: no hay listado de carpetas ni se sale de la raíz con `..`.

**Código nativo en la JVM (26)**: huella con un dígito distinto, vacía, corta o larga; certificado de otro servidor; certificado que no es autoridad; IP pública, nombre de internet, http y `usuario@host`; servidor sin CA guardada; otro servidor con otra CA; el mismo servidor por `127.0.0.1` (el nombre no coincide); internet; archivo corrupto. **Todo falla cerrado.**

## Problemas de armado del APK (resueltos)

- Capacitor 9 exige Node 24; aquí hay Node 22. Se usa Capacitor 8.3.8.
- Gradle no lee el proxy del entorno y el `~/.gradle/gradle.properties` tenía uno viejo. El script le pasa el proxy vigente sin tocar ese archivo.
- El Java por defecto era solo el JRE (sin `javac`); Capacitor 8 pide Java 21. El script busca un JDK completo.
- `apksigner` leía una línea distinta del mismo archivo para cada contraseña. Ahora usa una variable de entorno.
- La suite buscaba al lector en la primera página de una lista paginada. Ahora usa el buscador.

## Lo que queda pendiente (importante)

1. **Probar en un celular Android real.** La pila de red de Android (Conscrypt) no es la de Java de escritorio. Falta emparejar, trabajar sin señal y **subir una foto** (`CapacitorHttp` con archivos está en el código, no probado).
2. **Revisión de seguridad por otra persona** de `ConfianzaNucleo.java` (~150 líneas, escritas aquí).
3. **El APK se baja por HTTP** del PC. Android solo exige que esté firmado, así que alguien en el wifi podría cambiarlo por otro firmado con su propia llave. Mitigación pendiente: mostrar la huella del APK al administrador (ver CONTINUIDAD fila 9c).
4. **Fotos servidas por `/storage`** (por ejemplo, el logo) pueden no verse dentro de la app: pasan por el WebView, que no usa la confianza del plugin.
5. **Lecturas sin enviar si se empareja con otro acueducto**: quedan en la app y se enviarían al servidor nuevo.
6. **Respaldar la llave de firma** (`~/.undreocol/apk-firma.jks` y `.clave`).
7. **El Camino B** (dominio con certificado público) elimina la mayor parte de este riesgo y además da acceso con datos móviles.

## Cómo correrlo

```bash
scripts/qa_playwright.sh                  # las 74 pruebas de navegador (≈8 min)
scripts/qa_playwright.sh -- -g "M[0-9]+\." # solo la suite M (APK)
movil/pruebas/probar_confianza.sh         # lógica nativa en la JVM (≈20 s)
cd be && php artisan test                 # 167 pruebas del servidor
```
La suite M necesita `caddy` en `~/.local/bin` y una IP privada en el equipo; si no, se omite.

---

## Continuación (noche del 9 de diciembre): dominio `undreocol.com` y modo público

Se compró el dominio y se probó contra la cuenta real de Cloudflare. Con el token de pruebas (permisos de túnel y DNS) se crearon y borraron túneles de verdad.

### Fallas reales encontradas (corregidas)

| # | Gravedad | Qué pasaba | Corrección | Prueba que la vigila |
|---|---|---|---|---|
| 2 | Alta (bloqueo de todos los lectores) | Detrás del túnel, **todas** las peticiones de internet llegan al PC desde `127.0.0.1` (ahí corre `cloudflared`). Los límites de intentos (ingreso, emparejamiento, recuperar) se volvían **uno solo para todo internet**: diez intentos fallidos de cualquiera bloqueaban a todos los lectores del acueducto. Lo destapó la regresión: la suite M agotaba el límite de `127.0.0.1` y la N quedaba bloqueada. | Middleware `ClientIpFromCloudflare`: usa `CF-Connecting-IP` **solo** si la conexión viene del propio PC y el valor es una IP válida. Desde el Wi‑Fi de la oficina el encabezado se ignora (no se puede falsificar). | `ClientIpFromCloudflareTest` (4, con 2 mutaciones atrapadas) y `probar_tunel.sh`: Cloudflare **sí** entrega la IP pública real en ese encabezado. |
| 3 | Alta (el celular no conectaría) | Un celular emparejado antes en red local tiene **fijada** la CA de la oficina como única confianza: con la dirección pública, rechazaría su certificado público. | Al emparejar en modo público la app llama `olvidar()`, que **restaura la confianza del sistema** (sin reiniciar la app). | `probar_confianza.sh` paso 7 (incluye una conexión real a un sitio con certificado público) y N4. |
| 4 | Media (pruebas) | El ayudante de las pruebas calculaba «hoy» en UTC: después de las 7 p. m. de Colombia el servidor rechazaba los gastos como «fecha futura» (con razón) y fallaban 3 pruebas antiguas. | `hoyBogota()` y `diasDesdeHoy()` desde la fecha de Colombia. | F1, I2, L5 corridas de noche. |
| 5 | Media (pruebas) | M8 y N3 daban por emparejado el celular porque la dirección era `/lector/…`, pero la app **arranca** en esa dirección aunque no esté emparejada. Una prueba así no demuestra nada. | `esperarEmparejado()`: exige que se vaya la pantalla de emparejar y que haya sesión guardada. | M8, N3, N4. |

### Qué se comprobó y pasa

- **Modo público del QR** (`UNDREOCOL_URL_PUBLICA`): el QR va sin huella; la app y el servidor aceptan **solo un subdominio** de `undreocol.com`. 15 direcciones tramposas rechazadas en el servidor y 16 en la app (sufijo disfrazado, dos niveles, puerto, ruta, consulta, usuario, http, guiones en los bordes, IP pública…). Una IP privada SIN huella o una dirección pública CON huella también se rechazan.
- **Pruebas unitarias** del lector del QR (`npm run test:unit`, 9 grupos), validadas con **3 mutaciones** de seguridad que las pruebas atrapan.
- **Suite N de Playwright** (6): segundo backend en modo público sobre la misma base; el administrador obtiene el QR aunque abra la pantalla desde una dirección que no es de red local; el celular empareja sin fijar certificado y sus pedidos van a la dirección pública; paso de red local a pública con «Conectar de nuevo»; QR alterados rechazados sin tocar la red; código usado con error claro.
- **Túnel real** (`scripts/cloudflare/probar_tunel.sh`, 28 comprobaciones): crear, repetir sin romper, no pisar un registro DNS ajeno, certificado público válido por HTTP/2, API, IP real del visitante, borrar sin dejar nada. Hallazgo: `cloudflared` debe usar `--protocol http2`; el modo por defecto (UDP) no conectó en esta red.
- **Código nativo** en la JVM: 32 comprobaciones. Las que necesitan internet se **omiten con aviso** si no hay salida (este equipo la tiene intermitente) en vez de fallar o pasar en falso.

### Pendiente
- Instalar `cloudflared` en el instalador de Windows: necesita un sitio de Caddy **solo en 127.0.0.1** para el túnel (el puerto 80 de hoy solo redirige a HTTPS) y su prueba en un Windows real.
- Probar la app en un celular Android real.
- Revocar el token de Cloudflare usado en estas pruebas.
