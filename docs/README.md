# Carpeta `docs`

| Documento | Para qué |
|---|---|
| [INSTALACION-WINDOWS.md](INSTALACION-WINDOWS.md) | **Guía vigente** para instalar UndreoCol en el PC de la oficina: instalador `.exe`, copias de seguridad, celulares, actualizar, restaurar y la lista de verificación manual (Anexo A). |
| [AUDITORIA-SEGURIDAD-2026-12-10.md](AUDITORIA-SEGURIDAD-2026-12-10.md) | La **auditoría de seguridad** con herramientas estándar: hallazgos, correcciones y límites. Se repite antes de cada versión con `scripts/auditoria/auditar.sh`. |
| [AUDITORIA-QA-2026-12-09.md](AUDITORIA-QA-2026-12-09.md), [AUDITORIA-QA-2026-12-08.md](AUDITORIA-QA-2026-12-08.md) | Las auditorías de **calidad** con pruebas automáticas (Playwright): fallas encontradas y cómo se corrigieron. |
| [capturas/](capturas/) | Las capturas del README, hechas con una oficina de demostración de datos inventados (`scripts/capturas/regenerar.sh`). |
| [legacy/](legacy/) | Los README y el resumen técnico originales de **PAMSIMAS**, el proyecto del que nació UndreoCol. Solo como historia. |

## Documentos históricos de PAMSIMAS (en indonesio)

Estas carpetas vienen del proyecto original y **no describen UndreoCol tal como es hoy**. Se conservan como referencia del diseño inicial:

| Carpeta | Contenido |
|---|---|
| `requirement/` | Requisitos originales: SRS, PRD, ERD, flujos de usuario y de negocio, contrato de API. |
| `tutorial/` | Uso de la aplicación y despliegue originales (con MySQL y Docker, que UndreoCol ya no usa). |
| `keadaan-saat-ini/` | Informes de avance del proyecto original. |
| `template/` | Plantillas del recibo y del informe originales de PAMSIMAS. |

Para el estado actual del sistema, lea [../CONTINUIDAD.md](../CONTINUIDAD.md). Para el mapa técnico, [../PROJECT_OVERVIEW.md](../PROJECT_OVERVIEW.md).
