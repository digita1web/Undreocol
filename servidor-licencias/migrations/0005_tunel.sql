-- Acceso desde datos móviles (túnel de Cloudflare) por acueducto.
-- tunel_sub: nombre elegido (limonar → limonar.undreocol.com). NULL = el acueducto no tiene el servicio.
-- tunel_id : túnel creado en Cloudflare ahora mismo (NULL si está apagado, suspendido o sin crear).
-- El TOKEN del túnel no se guarda aquí: se pide a Cloudflare cada vez que hace falta y solo se entrega
-- al PC del acueducto, por el canal autenticado de activar/renovar.
ALTER TABLE acueductos ADD COLUMN tunel_sub TEXT;
ALTER TABLE acueductos ADD COLUMN tunel_id TEXT;
CREATE UNIQUE INDEX acueductos_tunel_sub ON acueductos (tunel_sub) WHERE tunel_sub IS NOT NULL;
