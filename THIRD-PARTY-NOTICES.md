# Avisos de terceros

UndreoCol es software propietario de Mateo Castro (ver [LICENSE](LICENSE)). Incluye o usa los componentes siguientes, cada uno con su propia licencia, que se conserva y se respeta.

## PAMSIMAS (base original del sistema), licencia MIT

UndreoCol se construyó a partir de PAMSIMAS (https://github.com/luminariadev/pamsimas). Las partes que derivan de ese código conservan este aviso, como exige su licencia:

```
MIT License

Copyright (c) 2026 Rizkia Nuari Fujiana (luminariadev)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Programas que descarga el instalador

| Componente | Licencia | Sitio |
|---|---|---|
| PHP | PHP License 3.01 | https://www.php.net/license/ |
| Caddy | Apache-2.0 | https://github.com/caddyserver/caddy |
| restic | BSD-2-Clause | https://github.com/restic/restic |
| Microsoft Visual C++ Redistributable | Licencia de Microsoft (redistribuible) | https://aka.ms/vs/17/release/vc_redist.x64.exe |

## Bibliotecas principales

| Componente | Licencia |
|---|---|
| Laravel y sus dependencias PHP (Composer) | MIT y compatibles (ver `be/composer.lock`) |
| paragonie/sodium_compat (firma de licencias) | ISC |
| dompdf/dompdf (PDF de recibos e informes) | LGPL-2.1 |
| dompdf/php-font-lib | LGPL-2.1-or-later |
| dompdf/php-svg-lib | LGPL-3.0-or-later |
| nette/schema y nette/utils | doble licencia: se usan bajo **BSD-3-Clause** |
| React, Vite y dependencias JavaScript (npm) | MIT y compatibles (ver `fe/package-lock.json`) |
| Tesseract.js y tesseract.js-core (OCR) | Apache-2.0 |
| qrcode (códigos QR: «Conectar un celular» y verificación en dos pasos del panel de licencias) | MIT |
| Capacitor (`@capacitor/core`, `@capacitor/android`, `@capacitor/cli`; app del lector para Android, APK) | MIT |
| Bibliotecas AndroidX dentro del APK (appcompat, core, webkit…) | Apache-2.0 |
| @zxing/browser | MIT |
| @zxing/library (lectura del código QR de emparejamiento) | Apache-2.0 |
| Datos de idioma de Tesseract (`@tesseract.js-data/eng`) | MIT |
| Plantillas de los dígitos 0–9 del OCR (`fe/src/app/ocr/digitTemplateData.ts`): dígitos rasterizados a 16×26 desde las tipografías DejaVu (licencia Bitstream Vera / dominio público de los cambios de DejaVu) y Liberation (SIL Open Font License 1.1). No se incluyen las tipografías. | Bitstream Vera · OFL-1.1 |

**Bibliotecas LGPL (dompdf):** se distribuyen como código PHP sin modificar en `be/vendor/dompdf/`, con su texto de licencia. El usuario puede reemplazarlas o modificarlas; la licencia de UndreoCol no lo impide (punto 5 de [LICENSE](LICENSE)).

La lista completa de dependencias y sus licencias se puede obtener con `composer licenses` (en `be/`) y `npx license-checker` (en `fe/`).
