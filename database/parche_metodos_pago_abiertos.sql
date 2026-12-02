-- ============================================================
-- PARCHE — Que la tabla de métodos de pago sea la que manda
-- ============================================================
--
--     npm run db:sql -- database/parche_metodos_pago_abiertos.sql
--
-- Requiere haber corrido antes parche_metodos_pago.sql (el que crea la tabla).
--
-- Por qué: se pidió poder agregar métodos de pago desde el panel. Hoy no se
-- puede, porque cuatro restricciones CHECK admiten solo los seis códigos
-- originales: la pantalla dejaría crear "pse" y la base lo rechazaría al
-- momento de registrar el primer pago.
--
-- Qué cambia: se quitan esos cuatro CHECK y el catálogo pasa a ser la única
-- fuente de verdad. La API valida contra la tabla en cada pago, venta, pedido
-- y abono de compra (ver src/services/metodos-pago.service.js).
--
-- Lo que se pierde y lo que se gana, dicho claro: se pierde una barrera a
-- nivel de base —si alguien escribiera directo en PostgreSQL, ya nada le
-- impide poner un método inventado— y se gana que el panel sirva para lo que
-- se pidió. La validación no desaparece, se muda al código, que es donde
-- tiene que estar cuando la lista deja de ser fija.
--
-- Los pagos ya registrados no se tocan: quitar un CHECK no modifica datos.
--
-- Es idempotente: se puede correr dos veces.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Verificación previa: la tabla tiene que existir
-- ------------------------------------------------------------
-- Sin catálogo no hay con qué validar, y quitar los CHECK dejaría la columna
-- aceptando cualquier cosa. Mejor fallar aquí con un mensaje claro.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_schema = 'public' AND table_name = 'metodo_pago') THEN
    RAISE EXCEPTION
      'Falta la tabla metodo_pago. Corre primero: npm run db:sql -- database/parche_metodos_pago.sql';
  END IF;
END $$;

-- ------------------------------------------------------------
-- 2. Todo método que ya esté en uso tiene que estar en el catálogo
-- ------------------------------------------------------------
-- Si una venta vieja usó un código que no está en la tabla, al quitar el
-- CHECK quedaría huérfano y la API lo rechazaría en adelante. Se incorpora
-- desactivado: no se ofrece para nuevos pagos, pero el historial sigue
-- cuadrando y la pantalla lo muestra.
INSERT INTO metodo_pago (codigo, nombre, estado, orden)
SELECT DISTINCT usados.metodo,
       INITCAP(REPLACE(usados.metodo, '_', ' ')),
       FALSE,
       99
  FROM (
        SELECT metodo       FROM pagos         WHERE metodo IS NOT NULL
         UNION
        SELECT metodo       FROM pagos_compra  WHERE metodo IS NOT NULL
         UNION
        SELECT metodo_pago  FROM ventas        WHERE metodo_pago IS NOT NULL
         UNION
        SELECT metodo_pago  FROM pedidos       WHERE metodo_pago IS NOT NULL
       ) AS usados(metodo)
 WHERE NOT EXISTS (SELECT 1 FROM metodo_pago m WHERE m.codigo = usados.metodo)
ON CONFLICT (codigo) DO NOTHING;

-- ------------------------------------------------------------
-- 3. Quitar los cuatro CHECK
-- ------------------------------------------------------------
ALTER TABLE pagos        DROP CONSTRAINT IF EXISTS chk_pagos_metodo;
ALTER TABLE pagos_compra DROP CONSTRAINT IF EXISTS chk_pagoscompra_metodo;
ALTER TABLE ventas       DROP CONSTRAINT IF EXISTS chk_ventas_metodo_pago;
ALTER TABLE pedidos      DROP CONSTRAINT IF EXISTS chk_pedidos_metodo_pago;

-- ------------------------------------------------------------
-- 4. Comprobación
-- ------------------------------------------------------------
-- "CHECK que sobran" tiene que dar 0 y "métodos en uso sin catalogar"
-- también. Si el segundo diera más de 0, el paso 2 no alcanzó y habría
-- pagos con un método que la API ya no reconoce.
SELECT
    (SELECT COUNT(*) FROM pg_constraint
      WHERE conname IN ('chk_pagos_metodo', 'chk_pagoscompra_metodo',
                        'chk_ventas_metodo_pago', 'chk_pedidos_metodo_pago'))::INT
                                                    AS "CHECK que sobran",
    (SELECT COUNT(*) FROM metodo_pago)::INT         AS "métodos en el catálogo",
    (SELECT COUNT(*) FROM metodo_pago WHERE estado)::INT AS activos,
    (SELECT COUNT(*) FROM (
        SELECT metodo FROM pagos WHERE metodo IS NOT NULL
         UNION SELECT metodo FROM pagos_compra WHERE metodo IS NOT NULL
         UNION SELECT metodo_pago FROM ventas WHERE metodo_pago IS NOT NULL
         UNION SELECT metodo_pago FROM pedidos WHERE metodo_pago IS NOT NULL
     ) AS u(metodo)
     WHERE NOT EXISTS (SELECT 1 FROM metodo_pago m WHERE m.codigo = u.metodo))::INT
                                                    AS "métodos en uso sin catalogar";
