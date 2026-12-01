import { query } from "../db/pool.js";

/**
 * Modelo de Métodos de pago: aquí vive todo el SQL de esta entidad.
 *
 * La tabla es pequeña y fija (seis filas), así que no hay paginación ni
 * búsqueda: devolverlas todas es más barato que montar el andamiaje.
 */

/**
 * Lista los métodos.
 *
 * `estado` admite "active", "inactive" o "all". La pantalla de administración
 * pide "all" —necesita ver también los apagados para poder reactivarlos— y
 * los formularios de pago piden "active", que es el valor por defecto para
 * que un descuido no termine ofreciendo un método desactivado.
 */
async function listar({ estado = "active" } = {}) {
  const filtro = { active: true, inactive: false }[estado];

  const { rows } = await query(
    `SELECT id_metodo_pago, codigo, nombre, estado
       FROM metodo_pago
      ${filtro === undefined ? "" : "WHERE estado = $1"}
      ORDER BY orden, nombre`,
    filtro === undefined ? [] : [filtro]
  );
  return rows;
}

/** Un método por su id, o undefined si no existe. */
async function obtenerPorId(id) {
  const { rows } = await query(
    "SELECT id_metodo_pago, codigo, nombre, estado FROM metodo_pago WHERE id_metodo_pago = $1",
    [id]
  );
  return rows[0];
}

/** Activa o desactiva un método. Devuelve la fila ya actualizada. */
async function cambiarEstado(id, estado) {
  const { rows } = await query(
    `UPDATE metodo_pago
        SET estado = $2
      WHERE id_metodo_pago = $1
      RETURNING id_metodo_pago, codigo, nombre, estado`,
    [id, estado]
  );
  return rows[0];
}

/**
 * Busca un método por su código.
 *
 * Recibe `db` —la conexión de una transacción abierta— porque las
 * validaciones de pagos corren dentro de una: si esta consulta saliera por
 * otra conexión, leería un estado distinto al del resto de la operación.
 * Cuando no hay transacción (el caso de Pedidos) se pasa null y usa el pool.
 */
async function obtenerPorCodigo(db, codigo) {
  const ejecutar = db ? (sql, params) => db.query(sql, params) : query;
  const { rows } = await ejecutar(
    "SELECT id_metodo_pago, codigo, nombre, estado FROM metodo_pago WHERE codigo = $1",
    [codigo]
  );
  return rows[0];
}

export default { listar, obtenerPorId, cambiarEstado, obtenerPorCodigo };
