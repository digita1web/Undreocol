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
