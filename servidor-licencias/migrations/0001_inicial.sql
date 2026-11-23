-- Servidor de licencias de UndreoCol: esquema inicial.
CREATE TABLE administradores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario TEXT NOT NULL UNIQUE,
  clave_hash TEXT NOT NULL,
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sesiones (
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES administradores(id) ON DELETE CASCADE,
  vence TEXT NOT NULL,
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Una cuenta por acueducto: el correo y la contraseña que el proveedor le entrega.
CREATE TABLE acueductos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  nit TEXT,
  correo TEXT NOT NULL UNIQUE COLLATE NOCASE,
  clave_hash TEXT NOT NULL,
  clave_temporal INTEGER NOT NULL DEFAULT 1,
  vence TEXT NOT NULL,                       -- AAAA-MM-DD
  estado TEXT NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'suspendido')),
  max_instalaciones INTEGER NOT NULL DEFAULT 1,
  notas TEXT,
  creado TEXT NOT NULL DEFAULT (datetime('now')),
  actualizado TEXT NOT NULL DEFAULT (datetime('now'))
);

-- El PC donde está activa la licencia (la licencia queda atada a él).
CREATE TABLE instalaciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  acueducto_id INTEGER NOT NULL REFERENCES acueductos(id) ON DELETE CASCADE,
  instalacion_hash TEXT NOT NULL,            -- SHA-256 del identificador del PC
  secreto_hash TEXT NOT NULL,                -- SHA-256 del secreto que guarda el PC para renovar
  equipo TEXT,
  activa INTEGER NOT NULL DEFAULT 1,
  activada TEXT NOT NULL DEFAULT (datetime('now')),
  ultima_conexion TEXT
);
CREATE INDEX instalaciones_hash ON instalaciones (instalacion_hash);
CREATE INDEX instalaciones_acueducto ON instalaciones (acueducto_id);

-- Límite de intentos (contra quien intente adivinar contraseñas).
CREATE TABLE intentos (
  clave TEXT NOT NULL,
  ventana TEXT NOT NULL,
  cuenta INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (clave, ventana)
);

-- Historial de lo que pasa con cada acueducto.
CREATE TABLE eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  acueducto_id INTEGER,
  tipo TEXT NOT NULL,
  detalle TEXT,
  creado TEXT NOT NULL DEFAULT (datetime('now'))
);
