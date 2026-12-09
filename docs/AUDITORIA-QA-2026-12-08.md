# Auditoría de calidad de UndreoCol — diciembre de 2026

Antes de llevar UndreoCol a más acueductos quise someterlo a una auditoría seria: recorrer el sistema completo como lo usa una oficina, buscar fallas que un usuario podría sufrir, corregirlas y dejar cada caso vigilado para que no vuelva a aparecer.

Para automatizar el recorrido usé **Playwright**, la herramienta de pruebas de código abierto de Microsoft: abre un navegador real, entra al sistema, llena formularios, pulsa botones y comprueba cada resultado, igual que lo haría una persona, pero sin saltarse pasos y todas las veces de la misma forma.

Este documento resume lo que encontré, lo que corregí y lo que queda pendiente.

## En pocas palabras

- Encontré y corregí **14 fallas reales**. Las más importantes tocan el manejo del dinero (pagos, gastos, informe mensual) y el cumplimiento de la Ley 1581.
- Dejé una suite de **62 pruebas automáticas** en Playwright que recorre autenticación, suscriptores, lecturas, recibos, pagos, caja, gastos, informes, licencia, página pública y datos personales.
- Sumé **7 pruebas del servidor**, una por cada corrección de fondo. El servidor queda con 155 pruebas.
- Antes de corregir pasaban **43 de 58** pruebas. Después de corregir pasan **las 62 de 62** (58 generales y las 4 de licencia).

## Cómo la hice

1. Monté un entorno limpio idéntico al de producción: la misma versión que arma el instalador, una base de datos nueva y sin conexión al servidor de licencias, para no tocar datos reales.
2. Cada vez que una prueba falló, revisé la evidencia (captura de pantalla, estado de la página y código) y la clasifiqué:
   - **falla de la prueba** (un selector o un dato mal preparado): corregí la prueba;
   - **falla del montaje**: corregí el montaje;
   - **falla real del sistema**: escribí una prueba que la reproduce, guardé el resultado como evidencia del «antes» y luego la corregí.
3. Una regla que no rompí: **nunca cambié el sistema para que una prueba pasara**. Solo corregí lo que estaba mal para el usuario.
4. La licencia la probé con una llave de prueba, nunca con la llave maestra: firmé una licencia vencida para verificar el modo «solo consulta» y una vigente para comprobar que el sistema vuelve a la normalidad.

## Fallas encontradas y corregidas

| # | Gravedad | Qué pasaba | Corrección | Prueba que la vigila |
|---|---|---|---|---|
| 1 | Alta | En un PC lento, si se buscaba un suscriptor en **Pagos** antes de que cargara la lista, la lista completa llegaba después y reemplazaba la búsqueda. Se podía registrar un pago en la fila de otro suscriptor. | Cada consulta lleva un número y solo se muestra la última. | L1 |
| 2 | Alta | **Gastos y Caja** proponían la fecha de mañana después de las 7 de la noche, porque calculaban el día con la hora de Londres. Un gasto del 31 de diciembre quedaba en el informe de enero. | Una sola función para «hoy en Colombia», que usa la zona de Bogotá aunque el reloj de Windows esté mal configurado. | L2, L3 |
| 3 | Media | El servidor **aceptaba gastos y movimientos de caja con fecha futura**. | No se aceptan fechas después de hoy (hora de Colombia). | L4 y pruebas del servidor |
| 4 | Media-alta | Cuando se anulaba un gasto, **las filas del informe mensual no sumaban lo mismo que los totales**. Las filas salían de una fuente y los totales de otra. | Filas y totales salen de los mismos movimientos de caja. El gasto anulado aparece como gasto y su reversión como ingreso, como en cualquier libro contable. | L5 y pruebas del servidor |
| 5 | Alta (Ley 1581) | La oficina **no tenía cómo retirar la autorización de datos** de un suscriptor, aunque la Ayuda decía que sí. | Botón «Retirar autorización de datos» en el detalle del suscriptor, con confirmación. Borra el celular y el correo, conserva la constancia y queda en el registro de actividad. | L6 y pruebas del servidor |
| 6 | Media | Cinco ingresos fallidos **bloqueaban 15 minutos «¿Olvidó su contraseña?»**, justo cuando el administrador más la necesita. Todas las rutas limitadas compartían un mismo contador. | Cada acción tiene su propio límite. El de ingreso es por usuario: quien se equivoca no bloquea a los demás de la oficina. | A6, A7 y pruebas del servidor |
| 7 | Media | Si la cédula o la serie del medidor ya eran de otro suscriptor, **el motivo quedaba escondido detrás de la ventana** del formulario. | El motivo aparece dentro de la ventana. | B3, B4 |
| 8 | Media | Si la caja no tenía saldo, guardar un gasto **dejaba un borrador suelto**, y otro más con cada intento. | Guardar y registrar en caja es una sola operación: o se hace completa, o no queda nada. | Pruebas del servidor |
| 9 | Baja-media | Quedaban **textos en indonesio** (herencia del código original) en la ventana de gastos, Transparencia por zona, el perfil público y el detalle de entregas. | Traducidos. | F3 y revisión de idioma |
| 10 | Baja | Algunos **mensajes del servidor salían en inglés**, por ejemplo al escribir una fecha futura. | Mensajes y nombres de campos traducidos. | E4, L7 |
| 11 | Baja | La app instalable declaraba el **idioma indonesio**. | Declara español de Colombia. | K5 |
| 12 | Baja (proceso) | Mi revisión automática de idioma **no veía el texto pegado a un valor** (como «Saldo {valor}»), y por eso no había detectado la falla 9. | Ahora lo revisa. Con el cambio aparecieron cinco casos más, que corregí. | Revisión de idioma = 0 |
| 13 | Baja | Al pulsar «PDF» mientras cargaba el informe, el sistema decía «No hay movimientos». | Los botones esperan a que cargue el informe, y si el PDF falla lo dice. | G2 |
| 14 | Baja | Un suscriptor guardado sin sector **no se podía editar**. | El sector se toma de su manzana. | Pruebas del servidor |

## Lo que queda pendiente

1. **Probar en el mundo real:** un PC de oficina con Windows, celulares Android de gama baja (cámara, semáforo y trabajo sin señal) y una cuenta real de Cloudflare R2. Esta auditoría se hizo en navegador y en Linux.
2. **Limpiar `fe/.env`:** tiene una clave de un servicio de tiempo real que el sistema no usa. El instalador ya la arma vacía, así que no afecta a los PC instalados, pero conviene dejarla vacía también en el repositorio.
3. **Nombres internos heredados:** algunos códigos internos siguen en indonesio (por ejemplo, `qris`, que en pantalla dice «transferencias»). No los ve nadie, pero los renombraré con calma.
4. **Correr la suite antes de cada versión.** Tarda unos 15 minutos.

## Cómo correr la suite

Un solo comando monta todo desde cero (compila como el instalador, crea la base limpia y arranca el servidor) y corre las pruebas:

```bash
scripts/qa_playwright.sh              # suites A a L
scripts/qa_playwright.sh --licencia   # suite H: licencia vencida, solo consulta y renovación
```

El informe detallado queda en `fe/tests-e2e/reportes/html/index.html`.
