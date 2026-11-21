# UndreoCol

Sistema de código abierto para **acueductos comunitarios**: suscriptores, lectura de medidores, recibos, cobro, caja y reportes.

Creado por **Mateo Castro**. Está basado en [PAMSIMAS](https://github.com/luminariadev/pamsimas) de luminariadev, publicado con licencia MIT; ver [LICENSE](LICENSE) y [docs/legacy/README-PAMSIMAS.md](docs/legacy/README-PAMSIMAS.md).

## Documentos de control

- [CONTINUIDAD.md](CONTINUIDAD.md): dónde vamos, qué sigue y cómo retomar (léalo primero).
- [HARNESS.md](HARNESS.md): entorno, verificaciones obligatorias, reglas y trampas conocidas.
- [CHANGELOG.md](CHANGELOG.md): registro de cambios.

## Cómo funciona

- **Una instalación por acueducto.** Cada acueducto usa su propio equipo y su propia base SQLite, y desde **Ajustes** configura su nombre, su tarifa y el formato del recibo.
- **Tarifa:** `total = consumo (m³) × valor del m³ + cargo fijo`. El cargo fijo tiene nombre editable; por defecto es *Mantenimiento alcantarillado* de $ 5.000. Hay un recargo por mora fijo y configurable. No maneja estratos ni subsidios.
- **Recibo:** PDF A4 con 3 recibos por hoja. El nombre, NIT, ciudad, título, notas y firma se editan en Ajustes. Cada recibo impreso guarda el formato con el que se imprimió.

## Estado actual (honesto)

| Funcionalidad | Estado |
|---|---|
| Recibo editable en español y COP, con logo propio | ✅ |
| Lectura de medidor sin conexión | ❌ pendiente (la PWA solo guarda archivos estáticos) |
| Foto / escaneo (OCR) del medidor analógico | ❌ pendiente |
| Medidores digitales | ❌ más adelante |
| Interfaz completa en español | ✅ (verificado con `scripts/check_i18n.py` y prueba en navegador) |
| Pagos QRIS (Indonesia) | 🟡 por retirar |

## Requisitos

- PHP 8.4 con `pdo_sqlite`, Composer
- Node.js 22+

## Puesta en marcha (red local, SQLite)

```bash
# Backend
cd be
cp .env.example .env          # DB_CONNECTION=sqlite
php artisan key:generate
touch database/database.sqlite
php artisan migrate --seed
php artisan serve --host=0.0.0.0 --port=8000

# Frontend (otra terminal)
cd fe
cp .env.example .env          # VITE_USE_MOCK_API=false
npm ci
npm run dev -- --host
```

> ⚠️ Los seeders crean usuarios de prueba con contraseñas conocidas. Cámbielas antes de usar el sistema con datos reales.

## Pruebas

```bash
cd be && php artisan test
cd fe && npm run build && npm run lint
python3 scripts/check_i18n.py
```

## Licencia

MIT. Se conservan los avisos de copyright del proyecto original.
