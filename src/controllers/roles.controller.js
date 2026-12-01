import { query } from "../db/pool.js";
import { asyncHandler } from "../middlewares/errores.js";
import { POR_ROL, ROLES_DEL_SISTEMA, catalogo } from "../config/permisos.js";

/**
 * Controlador de Roles.
 *
 * Es de SOLO CONSULTA, y conviene entender por qué no se pueden crear roles
 * nuevos desde aquí: en esta API los roles no son filas de una tabla. Son
 * tres valores fijos que limita el CHECK de `usuarios.rol`, y sus permisos
 * viven en config/permisos.js. Lo que sí se personaliza es el juego de
 * permisos de UNA PERSONA (columna usuarios.permisos), y eso se hace desde
 * la pantalla de Usuarios.
 *
 * Permitir crear roles exigiría tabla de roles, tabla de rol-permiso, quitar
 * el CHECK y mover la resolución de permisos de código a base de datos. Es un
 * cambio de diseño, no un endpoint que falte.
 */

/** GET /api/roles — los tres roles, con sus permisos y cuánta gente los tiene. */
const listar = asyncHandler(async (_req, res) => {
  const { rows } = await query(
    "SELECT rol, COUNT(*)::INT AS total FROM usuarios WHERE estado GROUP BY rol"
  );
  const porRol = new Map(rows.map((r) => [r.rol, r.total]));

  const datos = ROLES_DEL_SISTEMA.map((rol) => ({
    ...rol,
    permissions: POR_ROL[rol.name] ?? [],
    usersCount: porRol.get(rol.name) ?? 0,
    estado: true
  }));

  // Se devuelve también `meta` porque la pantalla pagina de a 100 y lee
  // meta.totalPages para saber si debe pedir otra página. Con tres roles
  // siempre es una, pero si no viniera el campo haría una segunda consulta
  // en vano.
  res.json({ ok: true, datos, meta: { total: datos.length, page: 1, totalPages: 1 } });
});

/** GET /api/roles/permisos — catálogo completo, para pintar la matriz. */
const permisos = asyncHandler(async (_req, res) => {
  res.json({ ok: true, datos: catalogo() });
});

export default { listar, permisos };
