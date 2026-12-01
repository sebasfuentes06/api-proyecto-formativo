-- ============================================================
-- PARCHE — Catálogo de métodos de pago
-- ============================================================
--
--     npm run db:sql -- database/parche_metodos_pago.sql
--
-- Para qué: la pantalla "Métodos de pago" del panel necesita poder listar los
-- medios de pago y desactivar temporalmente alguno (por ejemplo, si se cae
-- Nequi o se deja de aceptar tarjeta una temporada). Hasta ahora el método
-- vivía únicamente como texto dentro de cada pago, así que no había dónde
-- marcar esa disponibilidad.
--
-- Qué NO hace, a propósito: no convierte `pagos.metodo` en una llave foránea.
-- Las columnas de texto y sus CHECK siguen igual. Son dos cosas distintas:
--   * el CHECK dice qué valores EXISTEN (vocabulario cerrado del sistema),
--   * esta tabla dice cuáles se OFRECEN hoy (decisión del administrador).
-- Migrar las cuatro columnas a llave foránea sería una operación mucho más
-- grande y arriesgada sobre datos de producción, y la pantalla no lo pide.
--
-- Es idempotente: se puede correr dos veces sin romper nada.
-- ============================================================

CREATE TABLE IF NOT EXISTS metodo_pago (
    id_metodo_pago  SERIAL PRIMARY KEY,
    codigo          VARCHAR(20)  NOT NULL UNIQUE,
    nombre          VARCHAR(50)  NOT NULL,
    estado          BOOLEAN      NOT NULL DEFAULT TRUE,
    orden           INT          NOT NULL DEFAULT 0
);

COMMENT ON TABLE  metodo_pago IS 'Medios de pago que el administrador puede activar o desactivar.';
COMMENT ON COLUMN metodo_pago.codigo IS 'Debe coincidir con los valores que aceptan los CHECK de pagos, ventas y pedidos.';
COMMENT ON COLUMN metodo_pago.estado IS 'FALSE = no se ofrece ni se acepta en pagos nuevos; los pagos ya registrados no se tocan.';

-- Los seis códigos son exactamente los que ya aceptan hoy
-- chk_pagos_metodo, chk_ventas_metodo_pago y chk_pedidos_metodo_pago.
-- Si aquí apareciera uno que el CHECK no admite, la pantalla ofrecería algo
-- que la base rechazaría después.
INSERT INTO metodo_pago (codigo, nombre, orden) VALUES
    ('efectivo',      'Efectivo',      1),
    ('transferencia', 'Transferencia', 2),
    ('nequi',         'Nequi',         3),
    ('daviplata',     'Daviplata',     4),
    ('tarjeta',       'Tarjeta',       5),
    ('wompi',         'Wompi',         6)
ON CONFLICT (codigo) DO NOTHING;

-- ------------------------------------------------------------
-- Comprobación
-- ------------------------------------------------------------
-- "sin respaldo en el CHECK" tiene que dar 0. Si diera más, alguien agregó un
-- método que la base va a rechazar al momento de registrar el pago.
SELECT
    (SELECT COUNT(*) FROM metodo_pago)::INT                      AS "métodos",
    (SELECT COUNT(*) FROM metodo_pago WHERE estado)::INT         AS activos,
    (SELECT COUNT(*) FROM metodo_pago
      WHERE codigo NOT IN ('efectivo','transferencia','nequi','daviplata','tarjeta','wompi'))::INT
                                                                 AS "sin respaldo en el CHECK";
