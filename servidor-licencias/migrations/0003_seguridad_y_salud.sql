-- Verificación en dos pasos del panel (código de 6 números de una app del celular).
ALTER TABLE administradores ADD COLUMN totp_secreto TEXT;              -- base32; NULL = sin activar
ALTER TABLE administradores ADD COLUMN totp_activo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE administradores ADD COLUMN totp_ultimo INTEGER NOT NULL DEFAULT 0; -- último paso usado (no se reutiliza un código)
ALTER TABLE administradores ADD COLUMN codigos_emergencia TEXT;        -- JSON: hashes de los códigos de un solo uso
-- Una sesión recién creada con contraseña queda «pendiente» hasta escribir el código.
ALTER TABLE sesiones ADD COLUMN verificada INTEGER NOT NULL DEFAULT 1;

-- Salud técnica que reporta cada PC al renovar (sin datos de suscriptores).
ALTER TABLE instalaciones ADD COLUMN version TEXT;
ALTER TABLE instalaciones ADD COLUMN ultima_copia TEXT;               -- fecha de la última copia buena
ALTER TABLE instalaciones ADD COLUMN copias TEXT;                     -- JSON resumido por destino (usb, r2)
ALTER TABLE instalaciones ADD COLUMN disco_gb REAL;
ALTER TABLE instalaciones ADD COLUMN reportado TEXT;
