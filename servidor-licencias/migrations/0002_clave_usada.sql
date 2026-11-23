-- Cada contraseña temporal sirve solo hasta 24 horas después de usarla por primera vez
-- (para reintentar una instalación). Después hay que generar una nueva en el panel.
ALTER TABLE acueductos ADD COLUMN clave_usada TEXT;
