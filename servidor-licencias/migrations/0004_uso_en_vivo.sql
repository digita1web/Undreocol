-- Uso agregado que reporta cada PC en su latido (solo conteos; nunca nombres ni datos de suscriptores).
ALTER TABLE instalaciones ADD COLUMN uso TEXT;   -- JSON: {"suscriptores":n,"lectores":n,"lecturas_mes":n}
