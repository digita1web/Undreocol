> [!CAUTION]
> **Software propietario. No se puede usar sin mi autorización.** © 2026 Mateo Castro. Todos los derechos reservados.
> El código está publicado solo para que se pueda consultar. No es software libre ni de código abierto. No se puede usar, copiar, instalar, distribuir, modificar ni tomar como base para otro programa sin una autorización mía por escrito. Usarlo sin permiso puede traer consecuencias civiles y penales por derecho de autor en Colombia. Más detalles en el [aviso legal](AVISO-LEGAL.md) y en la [licencia](LICENSE).

<p align="center">
  <img src="undreocol_brand_kit/logo/logo.svg" alt="Logo de UndreoCol" width="110">
</p>

<h1 align="center">UndreoCol</h1>

<p align="center">
  <b>El programa para manejar un acueducto comunitario en Colombia.</b><br>
  Suscriptores, lecturas de medidores, recibos, pagos, caja e informes, en el PC de la oficina y en el celular del lector.
</p>

<p align="center">
  <a href="https://digita1web.github.io/Undreocol/"><b>Descargar</b></a> ·
  <a href="docs/INSTALACION-WINDOWS.md">Guía de instalación</a> ·
  <a href="docs/AUDITORIA-SEGURIDAD-2026-12-10.md">Auditoría de seguridad</a> ·
  <a href="CHANGELOG.md">Qué hay de nuevo</a>
</p>

<p align="center">
  <img src="docs/capturas/portada.webp" alt="El panel de la oficina y la app del lector de UndreoCol" width="900">
</p>

<p align="center"><sub>Capturas del sistema con datos de ejemplo inventados («Acueducto Comunitario Aguas Claras»).</sub></p>

Hice UndreoCol pensando en los acueductos de barrio y de vereda, donde casi siempre hay un solo PC en la oficina, internet que va y viene, y lectores que recorren calles sin señal. Por eso el programa se instala en el PC del acueducto y los datos se quedan ahí, no en la nube. Cada acueducto tiene su propia instalación, su base de datos y sus copias de seguridad. Todo está en español, en pesos colombianos y con la hora de Colombia.

UndreoCol se usa por suscripción. El acueducto que la contrata recibe un correo y una contraseña para activar su PC. Si le interesa, escríbame por la [página](https://digita1web.github.io/Undreocol/).

---

## Cómo funciona

```mermaid
flowchart LR
    subgraph Oficina["PC de la oficina (Windows)"]
        W["Panel del administrador<br/>(navegador)"]
        S["Servidor UndreoCol<br/>Laravel · SQLite · Caddy"]
        B[("Datos, fotos y claves<br/>copias cifradas dos veces al día")]
        W --> S --> B
    end
    subgraph Calle["Celulares de los lectores (Android)"]
        A["App del lector<br/>funciona sin señal"]
    end
    A -- "Wi‑Fi de la oficina<br/>o datos móviles" --> S
    S -. "licencia y 'sigo vivo'" .-> L["Servidor de licencias<br/>(Cloudflare Workers)"]
    S -- "copia cifrada" --> C[("USB y Cloudflare R2")]
    L -. "túnel opcional" .-> T["Cloudflare Tunnel<br/>(sin abrir puertos)"]
    T -. "solo la API del lector" .-> S
```

- **Los datos viven en el PC del acueducto.** Lo único que está en internet es el servidor de licencias (para activar y renovar) y, si se contrata, el túnel que deja a los lectores sincronizar desde la calle.
- **El lector nunca recibe dinero y trabaja sin señal.** Guarda las lecturas en el celular y las envía solas cuando hay conexión, sin repetirlas.
- **Los pagos se reciben en la oficina**, los registra el administrador con el número de comprobante.

## Qué hace

### En la oficina

<table>
<tr>
<td width="50%"><a href="docs/capturas/admin-inicio.webp"><img src="docs/capturas/admin-inicio.webp" alt="Inicio del panel: recaudo del mes, facturas por pagar y resumen de caja"></a><br><sub><b>Inicio.</b> Recaudo del mes, facturas pendientes, gastos y el saldo de cada caja.</sub></td>
<td width="50%"><a href="docs/capturas/admin-pagos.webp"><img src="docs/capturas/admin-pagos.webp" alt="Registrar pagos recibidos en la oficina"></a><br><sub><b>Registrar pagos.</b> Nequi, Daviplata, transferencia y, si se quiere, efectivo, con comprobante único.</sub></td>
</tr>
<tr>
<td width="50%"><a href="docs/capturas/admin-recibos.webp"><img src="docs/capturas/admin-recibos.webp" alt="Imprimir recibos por lector"></a><br><sub><b>Imprimir recibos.</b> Por lector y por mes. Un recibo impreso se puede volver a imprimir igual que la primera vez.</sub></td>
<td width="50%"><a href="docs/capturas/admin-reportes.webp"><img src="docs/capturas/admin-reportes.webp" alt="Informe mensual de ingresos y gastos"></a><br><sub><b>Informe mensual.</b> Ingresos y gastos que cuadran con la caja, en pantalla, PDF o Word.</sub></td>
</tr>
<tr>
<td width="50%"><a href="docs/capturas/admin-suscriptores.webp"><img src="docs/capturas/admin-suscriptores.webp" alt="Lista de suscriptores"></a><br><sub><b>Suscriptores.</b> Con cédula, manzana, lote y serie del medidor.</sub></td>
<td width="50%"><a href="docs/capturas/admin-ajustes.webp"><img src="docs/capturas/admin-ajustes.webp" alt="Ajustes: periodo, tarifa, medidor, licencia y actualizaciones"></a><br><sub><b>Ajustes.</b> Periodo de cobro, tarifa, formato del recibo, licencia y actualizaciones.</sub></td>
</tr>
</table>

- **Recibo a la medida del acueducto.** En *Ajustes → Formato del recibo* se cambian el logo, el nombre, el NIT, el teléfono, el color, las notas y quién firma. Se imprime en hoja carta, con 1, 2 o 4 recibos por hoja. Un recibo ya impreso no cambia aunque después se modifiquen los ajustes.
- **Tarifa sencilla.** Consumo en m³ por el valor del m³, más un cargo fijo (por defecto «Mantenimiento alcantarillado», con nombre editable) y recargo por mora si se quiere. No maneja estratos ni subsidios.
- **Caja e informes.** Una caja por medio de pago, gastos con soporte y un informe mensual que siempre cuadra con lo registrado.

<p align="center">
  <img src="docs/capturas/recibo.webp" alt="Recibo impreso de ejemplo" width="520"><br>
  <sub>El recibo que sale impreso (PDF real, con datos de ejemplo).</sub>
</p>

### En la calle: la app del lector

<table>
<tr>
<td align="center" width="25%"><a href="docs/capturas/lector-inicio.webp"><img src="docs/capturas/lector-inicio.webp" alt="Inicio de la app del lector" width="200"></a><br><sub><b>Su mes.</b> Avance y lecturas pendientes.</sub></td>
<td align="center" width="25%"><a href="docs/capturas/lector-lectura.webp"><img src="docs/capturas/lector-lectura.webp" alt="Lectura de medidor" width="200"></a><br><sub><b>Lectura.</b> Foto obligatoria; el celular sugiere el número y el lector lo confirma.</sub></td>
<td align="center" width="25%"><a href="docs/capturas/lector-escanear.webp"><img src="docs/capturas/lector-escanear.webp" alt="Escanear medidor" width="200"></a><br><sub><b>Escanear medidor.</b> Con semáforo de la cámara y registro de suscriptores nuevos.</sub></td>
<td align="center" width="25%"><a href="docs/capturas/lector-sincronizacion.webp"><img src="docs/capturas/lector-sincronizacion.webp" alt="Sincronización" width="200"></a><br><sub><b>Sincronización.</b> Lo pendiente se envía solo al volver la señal.</sub></td>
</tr>
</table>

- **Funciona sin señal.** El lector baja su ruta con el Wi‑Fi de la oficina, toma las lecturas en la calle y, cuando vuelve a tener señal, se envían solas. Aunque se envíe dos veces, la lectura nunca queda repetida.
- **App para Android (APK).** Una sola app para todos los acueductos. El administrador genera un código QR por lector (*Lectores → Conectar celular*), el lector lo escanea y queda conectado, sin instalar certificados. La app solo confía en el certificado de su oficina.
- **Datos móviles, si se contrata.** Con el acceso por internet, el lector sincroniza desde cualquier lugar, sin abrir puertos en el router ni publicar la IP del PC. Por ese camino solo pasa lo que usa el celular del lector.
- **Escanear medidor y registrar suscriptores en la calle.** El fontanero toma la foto del medidor y la cámara le avisa con un semáforo (rojo, amarillo o verde) si la foto va a salir bien. En verde la toma sola. Luego escribe la serie: si ya está registrada, abre la lectura de ese suscriptor; si no, puede asignársela a uno que ya existe o registrar uno nuevo con su cédula, celular, manzana y lote.
- **Recibo por WhatsApp o correo.** El suscriptor autoriza el uso de sus datos firmando en el celular, como pide la Ley 1581. Desde ahí el lector le manda el recibo del mes, incluso sin señal. Cada envío queda registrado, y si pide que no le escriban más, la oficina retira la autorización y se borran su celular y su correo.
- **Foto obligatoria en cada lectura**, y **las lecturas dudosas las decide la oficina**: si llegan dos del mismo suscriptor en el mismo mes, ninguna reemplaza a la otra y el administrador las compara con la foto.

### Para la comunidad

<p align="center">
  <a href="docs/capturas/sitio-recaudo.webp"><img src="docs/capturas/sitio-recaudo.webp" alt="Página pública de transparencia" width="760"></a><br>
  <sub><b>Página pública de transparencia</b> (<code>/sitio</code>): la red de agua, el recaudo, los gastos, fallas, reclamos y preguntas frecuentes. Nunca muestra datos personales.</sub>
</p>

### Instalación, licencia y seguridad

- **Instalador para Windows.** Deja el sistema funcionando con conexión segura (https) en la red de la oficina, arranca solo al prender el PC, saca copias de seguridad cifradas dos veces al día (a una memoria USB y a internet) y se actualiza sin perder datos.
- **Pensado para PC modestos.** En equipos de 4 GB de memoria el sistema se pone solo en modo liviano (sin animaciones y con menos procesos en el servidor).
- **Licencia por suscripción.** El PC se activa una vez con el correo y la contraseña del acueducto y después se renueva solo. Avisa 15 días antes de vencer y da 10 días de espera; si no se renueva, queda en solo consulta (se puede ver e imprimir, no registrar). Los datos nunca se borran ni se bloquean.
- **Sin contraseñas por defecto.** El administrador y cada lector cambian su contraseña temporal la primera vez que entran.
- **Panel del proveedor en tiempo real.** Yo veo cada acueducto activado: si está en línea, su versión, el estado de las copias y el espacio en disco, nunca datos de los suscriptores. El propio sistema avisa mientras se usa, y la licencia, las renovaciones y el acceso por internet se manejan desde ahí.

<p align="center">
  <a href="docs/capturas/panel-proveedor.webp"><img src="docs/capturas/panel-proveedor.webp" alt="Centro de control del proveedor" width="820"></a><br>
  <sub><b>Centro de control del proveedor</b> (con acueductos de ejemplo): quién está en línea, versiones, copias, disco y licencias por vencer.</sub>
</p>

## Seguridad

La seguridad no se deja para el final. Cada versión pasa por una auditoría con herramientas estándar de código abierto, y el [informe del 10 de diciembre de 2026](docs/AUDITORIA-SEGURIDAD-2026-12-10.md) cuenta lo que se encontró, lo que se corrigió y lo que no se pudo cubrir.

| Qué se revisa | Con qué |
|---|---|
| Secretos en todo el historial del repositorio | gitleaks |
| Dependencias con vulnerabilidades conocidas | osv-scanner, `npm audit`, `composer audit` |
| Configuración peligrosa en archivos | trivy |
| Análisis estático del código (JS, TypeScript, PHP, Java) | semgrep |
| Intentos de saltarse el filtro del acceso por internet (398) | batería propia, nuclei y OWASP ZAP |

Algunas decisiones de diseño: el PC no abre puertos ni publica su IP; por internet solo sale la API del lector (el panel del administrador, la web y los archivos no); el token del túnel va cifrado y nunca queda en un registro; la app Android solo confía en el certificado de su oficina, verificado por huella; y los datos personales siguen la Ley 1581 (autorización firmada, retiro y constancia). La auditoría se repite con `scripts/auditoria/auditar.sh`.

## Cómo va

| Parte | Estado |
|---|---|
| Recibo, tarifa, pagos en la oficina, caja e informes | Listo |
| App del lector sin señal, sin lecturas repetidas, conflictos | Listo, probado cortando la red en un navegador real |
| App Android (APK) con código QR | Listo y publicado. Me falta probarla en celulares Android de verdad |
| Autorización de datos y recibo por WhatsApp o correo | Listo. Me falta probarlo en celulares Android de verdad |
| Escanear medidor, semáforo de la cámara y registro de suscriptores | Listo. Me falta probar el semáforo con medidores reales en la calle |
| Panel del proveedor en tiempo real y licencias por suscripción | Listo y en uso con un acueducto |
| Acceso por datos móviles (Cloudflare Tunnel) | Listo y probado en Linux y contra Cloudflare real (creación del túnel). Me falta probar el servicio en un PC con Windows y un túnel real |
| Auditoría de calidad con pruebas automáticas (Playwright) | Hecha en diciembre de 2026: [informe](docs/AUDITORIA-QA-2026-12-09.md) |
| Auditoría de seguridad con herramientas estándar | Hecha el 10 de diciembre de 2026: 3 problemas reales corregidos (uno crítico en el APK) y 0 pendientes. [Informe](docs/AUDITORIA-SEGURIDAD-2026-12-10.md) |
| Instalador, copias, restauración y actualización | Probado a fondo en Linux y en una máquina virtual con Windows 10, y en uso en un PC de acueducto. Me falta la revisión completa con celulares reales y una cuenta real de Cloudflare R2 |
| Medidores digitales | Para más adelante |

Antes de usarlo con datos reales hay que hacer la revisión a mano en el PC de la oficina y en por lo menos dos celulares Android. La lista está en el [anexo A de la guía de instalación](docs/INSTALACION-WINDOWS.md#anexo-a--lista-de-verificación-manual-para-quien-instala-en-el-pc-real).

## Instalarlo en un acueducto

Baje `UndreoCol-Instalador.exe` desde la página <https://digita1web.github.io/Undreocol/>, ábralo con doble clic y siga los pasos, como cualquier programa. Tenga a mano el correo y la contraseña del acueducto. La guía completa, escrita para quien maneja la oficina, está en [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md). Para los lectores, la misma página ofrece la app de Android (`UndreoCol-Lector.apk`) con su huella SHA‑256 para comprobarla.

Lo que se necesita:

| Qué | Detalle |
|---|---|
| PC de la oficina | Windows 10 u 11 de 64 bits y 5 GB libres en el disco. **Memoria:** funciona con 4 GB (el sistema se ajusta solo a esos equipos); con 8 GB va más holgado. Que esté prendido durante la jornada y, mejor, que sea solo para el acueducto. |
| Wi‑Fi de la oficina | El PC y los celulares de los lectores en la misma red. El PC, mejor conectado por cable. |
| Internet en el PC | Para activar la licencia, actualizar, la copia a internet y, si se contrata, el acceso por datos móviles. |
| Celulares de los lectores | Android (la app APK, o el navegador Chrome). |
| Memoria USB | De 8 GB o más, solo para las copias. |
| Cuenta de Cloudflare | Gratis, para la copia a internet. |
| Acceso al router | Para dejarle fija la dirección (IP) al PC. |
| Papel y lapicero | Para la hoja de claves, que se guarda bajo llave. |

## Para quien trabaje en el código

### Carpetas

| Carpeta | Qué hay |
|---|---|
| [`be/`](be/) | El servidor: Laravel 12, PHP 8.4 y SQLite |
| [`fe/`](fe/) | La aplicación web: React, Vite y TypeScript. Se puede instalar en el celular y funciona sin señal |
| [`movil/`](movil/) | La app Android (APK) del lector, con Capacitor: empaqueta la aplicación web y fija el certificado de la oficina |
| [`instalacion/`](instalacion/) | El instalador de Windows (NSIS), los scripts de PowerShell y sus pruebas en Linux |
| [`servidor-licencias/`](servidor-licencias/) | El servidor de licencias y el panel del proveedor (Cloudflare Workers con D1) |
| [`landing/`](landing/) | La página pública de descarga y contacto (GitHub Pages) |
| [`scripts/`](scripts/) | Pruebas en navegador, [auditoría de seguridad](scripts/auditoria/), [capturas de la documentación](scripts/capturas/) y el script para publicar versiones |
| [`undreocol_brand_kit/`](undreocol_brand_kit/) | Logo, íconos y colores |

### Lo que hay que tener

PHP 8.4 con `pdo_sqlite`, `sqlite3`, `gd` y `mbstring`, Composer 2 y Node.js 22.

La primera vez:

```bash
cd be && cp .env.example .env && php artisan key:generate
touch database/database.sqlite && php artisan migrate --seed
cd ../fe && cp .env.example .env && npm ci
```

En `fe/.env` deje `VITE_USE_MOCK_API=false` y `VITE_REVERB_APP_KEY` vacío.

### Correrlo en el computador

Use `php -S` desde `be/public`. No use `php artisan serve`, porque no pasa variables como `DB_DATABASE` y termina usando otra base de datos.

```bash
# 1. Una base limpia
DB=/tmp/undreocol-smoke.sqlite; rm -f $DB; touch $DB
cd be
DB_CONNECTION=sqlite DB_DATABASE=$DB INITIAL_ADMIN_PASSWORD=Prueba-2026 php artisan migrate --seed --force

# 2. El servidor
cd public && DB_CONNECTION=sqlite DB_DATABASE=$DB BROADCAST_CONNECTION=log LICENCIA_EXIGIR=false \
  php -S 127.0.0.1:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php

# 3. La aplicación web, en otra terminal
cd fe && VITE_REVERB_APP_KEY= npx vite --host 127.0.0.1 --port 5173
```

No hay contraseña de administrador por defecto. Se toma de `INITIAL_ADMIN_PASSWORD`; si está vacía o es débil, se crea una al azar y se muestra una sola vez en la consola.

Para tener una oficina de demostración llena (suscriptores, pagos y gastos inventados) y rehacer las capturas de este README: `scripts/capturas/regenerar.sh`.

### Antes de cada commit

| Qué se corre | Para qué |
|---|---|
| `cd be && php artisan test` | Las 209 pruebas del servidor |
| `cd fe && npm run build && npm run lint` | Que compile y que el lint no tenga avisos nuevos |
| `python3 scripts/check_i18n.py` | Que no se haya colado texto en indonesio (debe dar 0) |
| Prueba en navegador | Si el cambio toca pantallas, mirar las capturas |

GitHub corre las tres primeras en cada push ([ci.yml](.github/workflows/ci.yml)).

Antes de publicar una versión corro además:

| Comando | Qué revisa |
|---|---|
| `scripts/auditoria/auditar.sh` | La [auditoría de seguridad](docs/AUDITORIA-SEGURIDAD-2026-12-10.md): secretos, dependencias, configuración, código y, con `NUCLEI` y `ZAP_SH`, el acceso por internet |
| `scripts/qa_playwright.sh` | La auditoría de calidad con Playwright (oficina, lector, dinero, informes, datos personales). `--licencia` prueba el modo solo consulta |
| `scripts/e2e_todas.sh` | Las pruebas de punta a punta de cada función (sin señal, recibo, autorización, escanear, cámara, reimprimir…) |
| `instalacion/pruebas/probar_todo.sh` | Instalar, copias, restaurar, actualizar y desinstalar, con los scripts reales de Windows |
| `servidor-licencias/pruebas/probar.sh` | El servidor de licencias de punta a punta, con un Cloudflare simulado |
| `movil/pruebas/probar_confianza.sh` | La lógica de confianza del certificado de la app Android |

### Publicar una versión

```bash
scripts/auditoria/auditar.sh rapida                                  # seguridad antes de publicar
instalacion/construir_instalador.sh ~/UndreoCol-instaladores         # arma el instalador (unos 120 MB)
scripts/publicar_version.sh v2026.12.15                              # lo sube a GitHub (pide el token)
servidor-licencias/desplegar.sh                                      # solo si cambió el servidor de licencias
```

La página siempre descarga la versión más reciente, y el script quita los instaladores viejos para que nadie baje uno por error. Las cuentas de cada acueducto se crean y se renuevan en el panel de licencias.

## Otros documentos

- [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md): cómo está armado el sistema por dentro.
- [CHANGELOG.md](CHANGELOG.md): qué cambió en cada versión.
- [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md): instalación en el PC de la oficina, copias, restauración, actualización y revisión a mano.
- [docs/AUDITORIA-SEGURIDAD-2026-12-10.md](docs/AUDITORIA-SEGURIDAD-2026-12-10.md): la auditoría de seguridad, con hallazgos, correcciones y límites.
- [docs/AUDITORIA-QA-2026-12-09.md](docs/AUDITORIA-QA-2026-12-09.md) y [docs/AUDITORIA-QA-2026-12-08.md](docs/AUDITORIA-QA-2026-12-08.md): las auditorías de calidad.
- [CONTINUIDAD.md](CONTINUIDAD.md) y [HARNESS.md](HARNESS.md): mis notas de trabajo (estado, pendientes, reglas y cómo se prueba cada cosa).

## Licencia y créditos

© 2026 Mateo Castro. Todos los derechos reservados. UndreoCol es software propietario: para usarlo se necesita una suscripción vigente y una licencia emitida por mí. No se puede copiar, distribuir ni modificar sin mi autorización por escrito ([LICENSE](LICENSE)).

UndreoCol partió de [PAMSIMAS](https://github.com/luminariadev/pamsimas) (© 2026 Rizkia Nuari Fujiana, luminariadev), que tiene licencia MIT, y su aviso se conserva. La biblioteca que arma los PDF (dompdf) es LGPL y quien use el programa conserva sus derechos sobre ella. Todo el detalle está en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). El README original de PAMSIMAS está en [docs/legacy/README-PAMSIMAS.md](docs/legacy/README-PAMSIMAS.md).

Programas de otros que usa el sistema, cada uno con su licencia:

| Programa | Para qué | Licencia |
|---|---|---|
| [Tesseract.js](https://github.com/naptha/tesseract.js) | Leer el número del medidor en el celular | Apache-2.0 |
| [Capacitor](https://capacitorjs.com) | La app Android del lector | MIT |
| [Caddy](https://caddyserver.com) | Servidor web y conexión segura en la oficina | Apache-2.0 |
| [cloudflared](https://github.com/cloudflare/cloudflared) | El túnel de Cloudflare para el acceso por datos móviles | Apache-2.0 |
| [restic](https://restic.net) | Copias de seguridad cifradas | BSD-2-Clause |
| [PHP](https://www.php.net) | El lenguaje del servidor | PHP License 3.01 |

Para auditar la seguridad: [gitleaks](https://github.com/gitleaks/gitleaks), [osv-scanner](https://github.com/google/osv-scanner), [trivy](https://github.com/aquasecurity/trivy), [semgrep](https://github.com/semgrep/semgrep), [nuclei](https://github.com/projectdiscovery/nuclei) y [OWASP ZAP](https://www.zaproxy.org), que se usan solo como herramientas y no forman parte del programa.

Las versiones exactas y sus huellas SHA-256 están en [instalacion/windows/versiones.psd1](instalacion/windows/versiones.psd1).
