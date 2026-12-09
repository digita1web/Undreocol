> [!CAUTION]
> **Software propietario. No se puede usar sin mi autorización.** © 2026 Mateo Castro. Todos los derechos reservados.
> El código está publicado solo para que se pueda consultar. No es software libre ni de código abierto. No se puede usar, copiar, instalar, distribuir, modificar ni tomar como base para otro programa sin una autorización mía por escrito. Usarlo sin permiso puede traer consecuencias civiles y penales por derecho de autor en Colombia. Más detalles en el [aviso legal](AVISO-LEGAL.md) y en la [licencia](LICENSE).

<p align="center">
  <img src="undreocol_brand_kit/logo/logo.svg" alt="Logo de UndreoCol" width="120">
</p>

<h1 align="center">UndreoCol</h1>

<p align="center">
  Programa para manejar un acueducto comunitario en Colombia: suscriptores, lecturas de medidores, recibos, pagos, caja e informes.
</p>

Hice UndreoCol pensando en los acueductos de barrio y de vereda, donde casi siempre hay un solo PC en la oficina, internet que va y viene, y lectores que recorren calles sin señal. Por eso el programa se instala en el PC del acueducto y los datos se quedan ahí, no en la nube. Cada acueducto tiene su propia instalación, su base de datos y sus copias de seguridad. Todo está en español, en pesos colombianos y con la hora de Colombia.

UndreoCol se usa por suscripción. El acueducto que la contrata recibe un correo y una contraseña para activar su PC. Si le interesa, escríbame por la [página](https://digita1web.github.io/Undreocol/).

---

## Qué hace

- **Recibo a la medida del acueducto.** En *Ajustes → Formato del recibo* se cambian el logo, el nombre, el NIT, el teléfono, el color, las notas y quién firma. Se imprime en hoja carta, con 1, 2 o 4 recibos por hoja. Un recibo ya impreso no cambia aunque después se modifiquen los ajustes.
- **Tarifa sencilla.** Consumo en m³ por el valor del m³, más un cargo fijo (por defecto «Mantenimiento alcantarillado», $5.000, con nombre editable) y recargo por mora si se quiere. No maneja estratos ni subsidios.
- **Los pagos se reciben en la oficina.** El administrador los registra con el número de comprobante: Nequi, Daviplata, transferencia y, si el acueducto quiere, efectivo. No hay pagos por internet y el lector nunca recibe plata.
- **La app del lector funciona sin señal.** El lector baja su ruta con el Wi‑Fi de la oficina, toma las lecturas en la calle y, cuando vuelve a tener señal, se envían solas. Aunque se envíe dos veces, la lectura nunca queda repetida.
- **Escanear medidor y registrar suscriptores en la calle.** El fontanero toma la foto del medidor y la cámara le avisa con un semáforo (rojo, amarillo o verde) si la foto va a salir bien. En verde la toma sola. Luego escribe la serie del medidor: si ya está registrada, abre la lectura de ese suscriptor; si no, puede asignársela a uno que ya existe o registrar uno nuevo con su cédula, celular, manzana y lote.
- **Recibo por WhatsApp o correo.** El suscriptor autoriza el uso de sus datos firmando en el celular del lector, como pide la Ley 1581. Desde ahí el lector le manda el recibo del mes, incluso sin señal. Cada envío queda registrado. Si el suscriptor pide que no le escriban más, la oficina retira la autorización desde su ficha: se borran su celular y su correo y queda la constancia.
- **Foto obligatoria en cada lectura.** Sin foto no se guarda. El celular sugiere el número que ve en la foto, pero el lector siempre lo revisa.
- **Las lecturas dudosas las decide la oficina.** Si llegan dos lecturas del mismo suscriptor en el mismo mes, ninguna reemplaza a la otra. El administrador las compara, con la foto, en *Facturación → Conflictos de lecturas*.
- **Instalador para Windows.** Deja el sistema funcionando con conexión segura (https) en la red de la oficina, arranca solo al prender el PC, saca copias de seguridad cifradas dos veces al día (a una memoria USB y a internet) y se actualiza sin perder datos.
- **Página pública de transparencia** (`/sitio`): información del acueducto, recaudo y gastos, la red de agua, fallas, reclamos y preguntas frecuentes. Nunca muestra datos personales de los suscriptores.
- **Pensado para PC modestos.** En equipos de 4 GB de memoria el sistema se pone solo en modo liviano (sin animaciones y con menos procesos en el servidor), así que funciona bien en el PC que casi siempre tiene la oficina.
- **Licencia por suscripción.** El PC se activa una vez con el correo y la contraseña del acueducto y después se renueva solo. Avisa 15 días antes de vencer y da 10 días de espera. Si no se renueva, el sistema queda en solo consulta: se puede ver e imprimir, pero no registrar. Los datos nunca se borran ni se bloquean.
- **Sin contraseñas por defecto.** El administrador y cada lector cambian su contraseña temporal la primera vez que entran.

## Cómo va

| Parte | Estado |
|---|---|
| Recibo, tarifa, pagos en la oficina, caja e informes | Listo |
| App del lector sin señal, sin lecturas repetidas, conflictos | Listo, probado cortando la red en un navegador real |
| Autorización de datos y recibo por WhatsApp o correo | Listo. Me falta probarlo en celulares Android de verdad |
| Escanear medidor, semáforo de la cámara y registro de suscriptores | Listo. Me falta probar el semáforo con medidores reales en la calle |
| Auditoría de calidad con pruebas automáticas (Playwright) | Hecha en diciembre de 2026: 14 fallas encontradas y corregidas, 62 de 62 pruebas aprobadas. El informe está en [docs/AUDITORIA-QA-2026-12-08.md](docs/AUDITORIA-QA-2026-12-08.md) |
| Instalador, copias, restauración y actualización | Probado a fondo en Linux y en una máquina virtual con Windows 10. Me falta la revisión completa en un PC de oficina real, con celulares reales y una cuenta real de Cloudflare R2 |
| Sincronizar desde cualquier lugar (Cloudflare Tunnel) | Para más adelante |
| Medidores digitales | Para más adelante |

Antes de usarlo con datos reales hay que hacer la revisión a mano en el PC de la oficina y en por lo menos dos celulares Android. La lista está en el [anexo A de la guía de instalación](docs/INSTALACION-WINDOWS.md#anexo-a--lista-de-verificación-manual-para-quien-instala-en-el-pc-real).

## Instalarlo en un acueducto

Baje `UndreoCol-Instalador.exe` desde la página <https://digita1web.github.io/Undreocol/>, ábralo con doble clic y siga los pasos, como cualquier programa. Tenga a mano el correo y la contraseña del acueducto. La guía completa, escrita para quien maneja la oficina, está en [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md).

Lo que se necesita:

| Qué | Detalle |
|---|---|
| PC de la oficina | Windows 10 u 11 de 64 bits y 5 GB libres en el disco. **Memoria:** funciona con 4 GB (el sistema se ajusta solo a esos equipos); con 8 GB va más holgado si en el mismo PC se usan otros programas. Que esté prendido durante la jornada y, mejor, que sea solo para el acueducto. |
| Wi‑Fi de la oficina | El PC y los celulares de los lectores en la misma red. El PC, mejor conectado por cable. |
| Internet en el PC | Solo para instalar, actualizar y la copia a internet. |
| Celulares de los lectores | Android con Chrome. |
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
| [`instalacion/`](instalacion/) | El instalador de Windows (NSIS), los scripts de PowerShell y sus pruebas en Linux |
| [`landing/`](landing/) | La página pública de descarga y contacto (GitHub Pages) |
| [`scripts/`](scripts/) | Revisiones y pruebas en navegador, y el script para publicar versiones |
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

### Antes de cada commit

| Qué se corre | Para qué |
|---|---|
| `cd be && php artisan test` | Las 155 pruebas del servidor |
| `cd fe && npm run build && npm run lint` | Que compile y que el lint no tenga avisos nuevos |
| `python3 scripts/check_i18n.py` | Que no se haya colado texto en indonesio (debe dar 0) |
| Prueba en navegador | Si el cambio toca pantallas, mirar las capturas |

GitHub corre las tres primeras en cada push ([ci.yml](.github/workflows/ci.yml)).

Antes de publicar una versión corro además las pruebas en navegador:

| Comando | Qué revisa |
|---|---|
| `scripts/qa_playwright.sh` | La auditoría completa con Playwright (62 pruebas: oficina, lector, dinero, informes, datos personales). Monta todo desde cero; `--licencia` prueba el modo solo consulta |
| `scripts/e2e_todas.sh` | Las pruebas de punta a punta de cada función (sin señal, recibo, autorización, escanear, cámara, reimprimir…) |
| `instalacion/pruebas/probar_todo.sh` | Instalar, copias, restaurar, actualizar y desinstalar, con los scripts reales de Windows |

### Publicar una versión

```bash
instalacion/construir_instalador.sh ~/UndreoCol-instaladores   # arma el instalador (unos 100 MB)
scripts/publicar_version.sh v2026.12.15                         # lo sube a GitHub (pide el token)
```

La página siempre descarga la versión más reciente, y el script quita los instaladores viejos para que nadie baje uno por error. Las cuentas de cada acueducto se crean y se renuevan en el panel de licencias (`servidor-licencias/`, en Cloudflare).

## Otros documentos

- [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md): cómo está armado el sistema por dentro.
- [CHANGELOG.md](CHANGELOG.md): qué cambió en cada versión.
- [docs/INSTALACION-WINDOWS.md](docs/INSTALACION-WINDOWS.md): instalación en el PC de la oficina, copias, restauración, actualización y revisión a mano.
- [docs/AUDITORIA-QA-2026-12-08.md](docs/AUDITORIA-QA-2026-12-08.md): la auditoría de calidad, con las fallas encontradas y cómo se corrigieron.
- [CONTINUIDAD.md](CONTINUIDAD.md) y [HARNESS.md](HARNESS.md): mis notas de trabajo (estado, pendientes, reglas y cómo se prueba cada cosa).

## Licencia y créditos

© 2026 Mateo Castro. Todos los derechos reservados. UndreoCol es software propietario: para usarlo se necesita una suscripción vigente y una licencia emitida por mí. No se puede copiar, distribuir ni modificar sin mi autorización por escrito ([LICENSE](LICENSE)).

UndreoCol partió de [PAMSIMAS](https://github.com/luminariadev/pamsimas) (© 2026 Rizkia Nuari Fujiana, luminariadev), que tiene licencia MIT, y su aviso se conserva. La biblioteca que arma los PDF (dompdf) es LGPL y quien use el programa conserva sus derechos sobre ella. Todo el detalle está en [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). El README original de PAMSIMAS está en [docs/legacy/README-PAMSIMAS.md](docs/legacy/README-PAMSIMAS.md).

Programas de otros que usa el sistema, cada uno con su licencia:

| Programa | Para qué | Licencia |
|---|---|---|
| [Tesseract.js](https://github.com/naptha/tesseract.js) | Leer el número del medidor en el celular | Apache-2.0 |
| [Caddy](https://caddyserver.com) | Servidor web y conexión segura en la oficina | Apache-2.0 |
| [restic](https://restic.net) | Copias de seguridad cifradas | BSD-2-Clause |
| [PHP](https://www.php.net) | El lenguaje del servidor | PHP License 3.01 |

Las versiones exactas y sus huellas SHA-256 están en [instalacion/windows/versiones.psd1](instalacion/windows/versiones.psd1).
