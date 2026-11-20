# CONTINUIDAD — dónde vamos y por dónde seguir

Estado vivo de Undrecol. **Se actualiza al cerrar cada sesión de trabajo**, en el mismo commit que el trabajo. Para retomar, se lee primero este archivo, después [HARNESS.md](HARNESS.md) (cómo se trabaja y se verifica) y [CHANGELOG.md](CHANGELOG.md) (qué cambió).

**Última actualización:** 2026-11-19 · rama `acueducto-colombia` · repositorio: [github.com/digita1web/Undreocol](https://github.com/digita1web/Undreocol)

---

## 1. Resumen en 30 segundos

- **Undrecol** es el sistema para acueductos comunitarios de Colombia, creado por Mateo Castro sobre la base de PAMSIMAS (licencia MIT).
- **Ya funciona:** interfaz en español, recibo editable con logo propio, instalación limpia en pesos (COP), lectura de medidores por el lector y **pago en la oficina** (Nequi, Daviplata, transferencia) registrado por el administrador.
- **Lo siguiente:** cerrar el punto 2 (seguridad: contraseñas por defecto y dependencias). Luego el punto 3: lectura del medidor con foto y OCR, y funcionamiento sin señal.
- **Respaldo:** el código está en GitHub y el CI pasa en verde (ver §5.1).

---

## 2. Hoja de ruta

| # | Punto | Estado |
|---|---|---|
| 1 | Marca Undrecol, recibo editable, logo, interfaz 100 % en español | ✅ Hecho |
| 2a | Pagos en oficina (Nequi, Daviplata, transferencia; efectivo opcional) y lector solo de lecturas | ✅ Hecho |
| 2b | Seguridad: sin contraseñas por defecto, contraseña propia del lector, cambio obligatorio al primer ingreso, dependencias sin avisos | ✅ Hecho |
| 3 | App del lector **sin conexión**: descarga de ruta, cola en el celular, sincronización idempotente (sin duplicados) y revisión de conflictos | ✅ Hecho (probado con la red cortada en navegador real) |
| 4 | Foto obligatoria + OCR offline (Tesseract.js) ajustado al medidor **Rain Meter LXSG‑13D1** (solo rodillos negros = m³; rodillo a medio girar → el menor); el lector confirma | ⏭️ **Siguiente** |
| 5 | Instalación en el **PC Windows** de la oficina: guía + script, arranque automático, sincronización por **Wi‑Fi de la oficina**; copias automáticas **cifradas** a USB y a **Cloudflare R2** (gratis) + prueba de restauración | ⏳ Pendiente |
| 6 | *(Opcional, ~USD 10/año por dominio)* Cloudflare Tunnel para sincronizar desde cualquier lugar y publicar el sitio | ⏳ Cuando haya presupuesto |
| 7 | Medidores digitales; eventualmente todo en Cloudflare (Workers + D1, que es SQLite) | ⏳ Futuro |

---

## 3. Qué está hecho (con commits)

| Commit | Qué |
|---|---|
| `a32c4f0` | Marca Undrecol, recibo editable desde Ajustes, README en español, SQLite y PHP 8.4 por defecto |
| `34c9123` | Logo propio del acueducto en el recibo, íconos, prefijo `REC-` |
| `52097a2` | Mensajes del backend, validación y correo en español |
| `0dea09e` … `8cbd1ef` | Interfaz completa en español, formato `es-CO`, rutas `/admin`, `/lector`, `/sitio` |
| `bbedf1b` | Instalación limpia (solo administrador, sin datos de Indonesia), cajas en COP |
| `0f5d9b1` | Correcciones halladas con prueba real en navegador; scripts de verificación; CI |
| `be430dc` | HARNESS.md y CHANGELOG.md |
| `b6fa08a` | Pagos en oficina (backend): API, medios configurables, anulación, migración |
| `a1bca1b` | Pantalla "Registrar pagos", lector solo de lecturas, ficha del lector con lecturas |

**Verificación al cierre de `a1bca1b`:** 60 tests de backend ✅ · compilación y lint ✅ · `check_i18n` = 0 ✅ · prueba de humo de 19 pantallas ✅ · prueba de punta a punta del pago en navegador ✅ ($41.000 a la caja Nequi).

---

## 4. Decisiones tomadas (no reabrir sin motivo)

| Decisión | Detalle |
|---|---|
| Una instalación por acueducto | Cada uno con su equipo y su SQLite. No multi-tenant. |
| Tarifa | `consumo (m³) × valor del m³ + cargo fijo`. Cargo fijo = mantenimiento del alcantarillado, $ 5.000. Sin estratos ni subsidios. |
| Recibo | Editable por acueducto (textos, notas, firmante, logo); lo impreso queda congelado. |
| Pagos | Solo en la oficina, por Nequi, Daviplata o transferencia; **sin pagos en línea**. Efectivo opcional por configuración. |
| Quién hace qué | El administrador registra pagos; el lector solo lee medidores. Sin rol de cajero aparte. |
| Cobro | No se cobra sin recibo impreso (o reimpreso tras corregir una lectura). |
| Medidores | Analógicos con lectura por foto/OCR (punto 3); digitales más adelante. |
| Licencia | MIT; se conserva el aviso de luminariadev. |
| Infraestructura (2026-11-19) | Servidor principal = PC **Windows** de la oficina (tiene internet y Wi‑Fi). Sin costo: los lectores sincronizan por el Wi‑Fi de la oficina. Respaldo "híbrido" = copias cifradas automáticas a USB + Cloudflare R2; **no** dos servidores vivos sincronizados (riesgo de conflictos). |
| Sin señal en campo | En partes del barrio no hay señal: la lectura debe funcionar 100 % sin conexión y sincronizar después sin duplicar ni sobrescribir. |
| Medidor | Rain Meter LXSG‑13D1 (rodillos analógicos); digitales en el futuro. |

Reglas técnicas detalladas: [HARNESS.md §4](HARNESS.md#4-reglas-del-proyecto).

---

## 5. Pendientes y riesgos conocidos

### 5.1 ✅ Respaldo del código (resuelto el 2026-11-19)
- `origin` = **https://github.com/digita1web/Undreocol** (repositorio propio). La rama `acueducto-colombia` está subida y enlazada (`git push` sin argumentos).
- `upstream` = repositorio original `luminariadev/pamsimas`: solo como referencia. **No subir ahí.**
- El primer CI en GitHub ([ejecución 44650217252](https://github.com/digita1web/Undreocol/actions/runs/44650217252)) pasó en verde.
- Pendiente menor: el nombre del repositorio es `Undreocol` y el del sistema es `Undrecol`. Si se renombra en GitHub, hay que actualizar `git remote set-url origin ...`.
- Al cerrar cada sesión: `git push` para que lo hecho no quede solo en este equipo.
- 2026-11-19: se reescribió la historia de los 14 commits de Undrecol para quitar la línea `Co-Authored-By` de la herramienta (decisión del usuario); los identificadores de commit cambiaron y este archivo y CHANGELOG.md ya usan los nuevos. **Regla:** los commits no llevan coautores de herramientas.

### 5.2 Técnicos
- 4 avisos moderados de npm solo en herramientas de compilación (`glob`/`minimatch` vía `vite-plugin-pwa`); ver HARNESS §7.
- La base de datos demo (`SEED_DEMO_DATA=true`) conserva contraseñas conocidas a propósito (solo para pruebas; nunca en producción).
- Datos demo (`SEED_DEMO_DATA=true`) y repositorios *mock* del frontend siguen con datos de Indonesia; los usan 11 archivos de test.
- Restos heredados solo para historial: código `qris`, entregas del lector (`/admin/verificar-entregas`, fuera del menú), columna `qris_proof_path`.
- `docs/` sigue en indonesio; `docker-compose.yml` sin adaptar (no se usa Docker).
- Anclas del sitio público en indonesio (`/sitio#peta-air`).
- El frontend no tiene ejecutor de tests unitarios.

### 5.3 Entorno local
- PHP 8.4 estático y Composer en `~/.local/bin` (`export PATH=~/.local/bin:$PATH`).
- `be/.env` local quedó con `APP_LOCALE=es`, `APP_TIMEZONE=America/Bogota` e `INITIAL_ADMIN_PASSWORD=` vacía (genera una aleatoria); sigue con `DB_CONNECTION=mysql`, así que para usar SQLite hay que cambiarlo.
- `fe/.env` local tiene `VITE_REVERB_APP_KEY` con valor: hay que dejarlo vacío (no se usa Reverb).

---

## 6. Datos que faltan del acueducto

Se necesitan para el punto 3 y para el despliegue:

| Dato | Para qué |
|---|---|
| Número de suscriptores | Dimensionar el equipo y las copias de seguridad |
| ~~¿Hay señal en campo?~~ | ✅ Respondido: en algunas partes no hay señal |
| ~~Tipo de medidor~~ | ✅ Rain Meter LXSG‑13D1 (foto recibida) |
| Valor real del m³ de agua | Reemplazar el valor de ejemplo (3.000) en Ajustes |
| NIT, nombre, ciudad, firmante y logo | Configurar el recibo |
| Día de vencimiento y valor del recargo por mora | Ajustes (hoy: día 25 y $ 2.000) |

---

## 7. Cómo retomar (checklist)

```bash
cd ~/proyectos/acueducto && git checkout acueducto-colombia && git pull && git status
export PATH=~/.local/bin:$PATH
cd be && php artisan test                 # debe dar 75 pasando
cd ../fe && npm run build && npm run lint
cd .. && python3 scripts/check_i18n.py    # debe dar 0
```

Luego:
1. Leer §2 (hoja de ruta) y tomar el primer punto marcado ⏭️.
2. Seguir [HARNESS.md](HARNESS.md): puertas de calidad antes de cada commit y prueba en navegador si se tocan pantallas.
3. **Al terminar:** actualizar este archivo (fecha, §2, §3, §5) y [CHANGELOG.md](CHANGELOG.md), hacer commit y `git push`.

---

## 8. Próximo paso concreto

**Punto 4: foto del medidor y OCR, sin conexión.** Se construye sobre la cola del punto 3:
1. **Foto obligatoria** al guardar la lectura. Se comprime en el celular (~100–150 KB) y se guarda en IndexedDB junto a la lectura, con el mismo UUID.
2. **Subida de fotos** al sincronizar, en un paso separado y reanudable, después de confirmar la lectura. Se guardan en el disco **privado** del servidor y solo las ve el administrador (como evidencia, también en los conflictos).
3. **OCR en el celular, sin red** (Tesseract.js con sus datos guardados por el service worker): recuadro guía para encuadrar los **rodillos negros** del Rain Meter LXSG‑13D1, lectura solo de dígitos, regla del rodillo a medio girar (el menor). **El lector siempre confirma o corrige.**
4. Medir el tiempo y la precisión del OCR en un celular de gama baja. Si no es útil, la foto queda como evidencia y la lectura sigue siendo manual.

Limitaciones conocidas del punto 3 (documentadas en HARNESS R9): iniciar sesión necesita conexión; la sincronización corre con la app abierta.
