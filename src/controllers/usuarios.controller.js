import bcrypt from "bcryptjs";
import { query, transaccion } from "../db/pool.js";
import { ErrorHttp, asyncHandler } from "../middlewares/errores.js";
import { ROLES } from "../middlewares/auth.js";
import { paginacion, respuestaListado } from "../utils/consulta.js";
import { correos } from "../services/correo.service.js";
import { TODOS, ROLES_DEL_SISTEMA, asignablesPara, permisosEfectivos } from "../config/permisos.js";

/**
 * Gestión de usuarios de la app (solo Administrador).
 *
 * Reglas:
 *  - Roles válidos: Administrador, Vendedor, Cliente.
 *  - Un usuario Cliente siempre queda enlazado a una ficha de cliente, y una
 *    ficha tiene como máximo un usuario.
 *  - Nunca puede quedar el sistema sin un Administrador activo (si no, nadie
 *    podría volver a crear usuarios). Mismo resguardo que en el proyecto web.
 *  - Los usuarios no se borran (tienen ventas y pagos a su nombre): se
 *    desactivan.
 *  - Quien se registra desde la app queda "pendiente": no entra hasta que el
 *    Administrador lo apruebe (y le asigne rol) con /aprobar, o lo rechace.
 */

const PATRON_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SELECT_BASE = `
  SELECT u.id_usuario, u.nombre, u.correo, u.rol, u.estado, u.id_cliente,
         u.ultimo_acceso, u.created_at, u.aprobacion, u.telefono, u.motivo_rechazo, u.revisado_en,
         u.permisos, u.correo_verificado,
         c.nombre AS cliente
    FROM usuarios u
    LEFT JOIN clientes c ON c.id_cliente = u.id_cliente
`;

/** Agrega los permisos que de verdad tiene (los del rol o los ajustados). */
const conPermisos = (u) => u && { ...u, permisos_personalizados: Array.isArray(u.permisos), permisos: permisosEfectivos(u.rol, u.permisos) };

/**
 * Permisos ajustados a mano para una persona. null = los de su rol.
 * Solo se aceptan los que su rol puede tener.
 */
function leerPermisos(rol, permisos) {
  if (permisos === undefined) return undefined;
  if (permisos === null || rol === "Administrador" || rol === "Cliente") return null;
  if (!Array.isArray(permisos)) throw new ErrorHttp(400, "Los permisos deben ser una lista.", { permisos: "Lista." });
  const desconocidos = permisos.filter((p) => !TODOS.includes(p));
  if (desconocidos.length) throw new ErrorHttp(400, `Permisos no válidos: ${desconocidos.join(", ")}.`, { permisos: "No válidos." });
  const validos = asignablesPara(rol);
  return [...new Set(permisos.filter((p) => validos.includes(p)))];
}

/** Lo que solo puede hacer un Administrador dentro del módulo de usuarios. */
function soloAdministrador(req, mensaje) {
  if (req.usuario?.rol !== "Administrador") throw new ErrorHttp(403, mensaje);
}

async function obtener(id) {
  const { rows } = await query(`${SELECT_BASE} WHERE u.id_usuario = $1`, [id]);
  return conPermisos(rows[0] ?? null);
}

/** Revisa rol / cliente enlazado. Devuelve el id_cliente que se debe guardar. */
async function validarRolYCliente(db, { rol, id_cliente }, idUsuario = null) {
  if (!ROLES.includes(rol)) throw new ErrorHttp(400, "Rol no válido.", { rol: ROLES.join(", ") });
  if (rol !== "Cliente") return null;

  const idCliente = Number(id_cliente);
  if (!Number.isInteger(idCliente) || idCliente < 1) {
    throw new ErrorHttp(400, "Un usuario Cliente debe estar enlazado a una ficha de cliente.", { id_cliente: "Obligatorio." });
  }
  const { rows } = await db.query("SELECT id_cliente, nombre FROM clientes WHERE id_cliente = $1", [idCliente]);
  if (!rows[0]) throw new ErrorHttp(404, "No existe esa ficha de cliente.");
  const { rows: ocupado } = await db.query(
    "SELECT correo FROM usuarios WHERE id_cliente = $1 AND id_usuario IS DISTINCT FROM $2",
    [idCliente, idUsuario]
  );
  if (ocupado[0]) throw new ErrorHttp(409, `${rows[0].nombre} ya tiene acceso con el correo ${ocupado[0].correo}.`);
  return idCliente;
}

/** GET /api/usuarios?search=&rol=&status= */
const listar = asyncHandler(async (req, res) => {
  const { pagina, porPagina, offset } = paginacion(req.query);
  const condiciones = [];
  const valores = [];
  if (req.query.search?.trim()) {
    valores.push(`%${req.query.search.trim()}%`);
    condiciones.push(`(u.nombre ILIKE $${valores.length} OR u.correo ILIKE $${valores.length})`);
  }
  if (ROLES.includes(req.query.rol)) {
    valores.push(req.query.rol);
    condiciones.push(`u.rol = $${valores.length}`);
  }
  if (["pendiente", "aprobado", "rechazado"].includes(req.query.aprobacion)) {
    valores.push(req.query.aprobacion);
    condiciones.push(`u.aprobacion = $${valores.length}`);
  }
  if (req.query.status === "active") condiciones.push("u.estado");
  if (req.query.status === "inactive") condiciones.push("NOT u.estado");
  const where = condiciones.length ? `WHERE ${condiciones.join(" AND ")}` : "";

  const { rows: t } = await query(`SELECT COUNT(*)::INT AS total FROM usuarios u ${where}`, valores);
  const { rows } = await query(
    `${SELECT_BASE} ${where}
     ORDER BY (u.aprobacion = 'pendiente') DESC, u.estado DESC, array_position(ARRAY['Administrador','Vendedor','Cliente']::VARCHAR[], u.rol), u.nombre
     LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, porPagina, offset]
  );
  res.json(respuestaListado(rows.map(conPermisos), t[0].total, { pagina, porPagina }));
});

/** POST /api/usuarios  { nombre, correo, password, rol, id_cliente? } */
const crear = asyncHandler(async (req, res) => {
  const nombre = String(req.body.nombre ?? "").trim();
  const correo = String(req.body.correo ?? "").trim().toLowerCase();
  const password = String(req.body.password ?? "");
  const errores = {};
  if (nombre.length < 3) errores.nombre = "Escribe el nombre.";
  if (!PATRON_CORREO.test(correo)) errores.correo = "Correo no válido.";
  if (password.length < 8) errores.password = "Mínimo 8 caracteres.";
  if (Object.keys(errores).length) throw new ErrorHttp(400, "Revisa los datos enviados.", errores);
  if (req.body.rol === "Administrador") soloAdministrador(req, "Solo un Administrador puede crear otro Administrador.");
  if (req.body.permisos !== undefined && req.body.permisos !== null) soloAdministrador(req, "Solo un Administrador asigna permisos.");
  const permisos = leerPermisos(req.body.rol, req.body.permisos) ?? null;

  const id = await transaccion(async (db) => {
    const idCliente = await validarRolYCliente(db, req.body);
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      `INSERT INTO usuarios (nombre, correo, password_hash, rol, id_cliente, permisos)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id_usuario`,
      [nombre, correo, hash, req.body.rol, idCliente, permisos]
    );
    return rows[0].id_usuario;
  });
  res.status(201).json({ ok: true, mensaje: "Usuario creado.", datos: await obtener(id) });
});

/** PUT /api/usuarios/:id  { nombre?, correo?, rol?, estado?, id_cliente? } */
const actualizar = asyncHandler(async (req, res) => {
  await transaccion(async (db) => {
    // Se bloquean todos los administradores: así dos personas no pueden
    // desactivarse "al mismo tiempo" y dejar el sistema sin ninguno.
    await db.query("SELECT id_usuario FROM usuarios WHERE rol = 'Administrador' FOR UPDATE");
    const { rows } = await db.query("SELECT * FROM usuarios WHERE id_usuario = $1 FOR UPDATE", [req.idNumerico]);
    const actual = rows[0];
    if (!actual) throw new ErrorHttp(404, "No existe ese usuario.");
    if (actual.rol === "Administrador" || req.body.rol === "Administrador") {
      soloAdministrador(req, "Solo un Administrador puede modificar cuentas de Administrador.");
    }
    if (req.body.permisos !== undefined) soloAdministrador(req, "Solo un Administrador asigna permisos.");

    const nuevo = {
      nombre: req.body.nombre !== undefined ? String(req.body.nombre).trim() : actual.nombre,
      correo: req.body.correo !== undefined ? String(req.body.correo).trim().toLowerCase() : actual.correo,
      rol: req.body.rol ?? actual.rol,
      estado: req.body.estado ?? actual.estado,
      id_cliente: req.body.id_cliente !== undefined ? req.body.id_cliente : actual.id_cliente
    };
    if (nuevo.nombre.length < 3) throw new ErrorHttp(400, "Escribe el nombre.", { nombre: "Obligatorio." });
    if (!PATRON_CORREO.test(nuevo.correo)) throw new ErrorHttp(400, "Correo no válido.", { correo: "Formato." });
    if (typeof nuevo.estado !== "boolean") throw new ErrorHttp(400, "El estado debe ser verdadero o falso.");
    if (actual.aprobacion !== "aprobado" && nuevo.estado) {
      throw new ErrorHttp(409, "Esta cuenta es una solicitud de registro: apruébala con el botón Aprobar.");
    }
    const idCliente = await validarRolYCliente(db, nuevo, actual.id_usuario);
    // Si cambia el rol y no mandan permisos, vuelve a los de su nuevo rol.
    let permisos = leerPermisos(nuevo.rol, req.body.permisos);
    if (permisos === undefined) permisos = nuevo.rol === actual.rol ? actual.permisos : null;

    const dejaDeSerAdminActivo =
      actual.rol === "Administrador" && actual.estado && (nuevo.rol !== "Administrador" || !nuevo.estado);
    if (dejaDeSerAdminActivo) {
      const { rows: otros } = await db.query(
        "SELECT COUNT(*)::INT AS n FROM usuarios WHERE rol = 'Administrador' AND estado AND id_usuario <> $1",
        [actual.id_usuario]
      );
      if (otros[0].n === 0) {
        throw new ErrorHttp(409, "Es el único administrador activo. Crea o activa otro antes de cambiar este.");
      }
    }

    await db.query(
      `UPDATE usuarios SET nombre = $2, correo = $3::varchar, rol = $4, estado = $5, id_cliente = $6, permisos = $7,
              correo_verificado = CASE WHEN correo = $3::varchar THEN correo_verificado ELSE FALSE END
        WHERE id_usuario = $1`,
      [actual.id_usuario, nuevo.nombre, nuevo.correo, nuevo.rol, nuevo.estado, idCliente, nuevo.rol === "Administrador" ? null : permisos]
    );
  });
  res.json({ ok: true, mensaje: "Usuario actualizado.", datos: await obtener(req.idNumerico) });
});

/** PUT /api/usuarios/:id/password  { nueva } — la administradora restablece una clave olvidada. */
const restablecerPassword = asyncHandler(async (req, res) => {
  const nueva = String(req.body.nueva ?? "");
  if (nueva.length < 8) throw new ErrorHttp(400, "La contraseña debe tener al menos 8 caracteres.", { nueva: "Mínimo 8." });
  const { rows: u } = await query("SELECT rol FROM usuarios WHERE id_usuario = $1", [req.idNumerico]);
  if (u[0]?.rol === "Administrador") soloAdministrador(req, "Solo un Administrador puede cambiar la clave de otro Administrador.");
  const hash = await bcrypt.hash(nueva, 10);
  const { rowCount } = await query("UPDATE usuarios SET password_hash = $2 WHERE id_usuario = $1", [req.idNumerico, hash]);
  if (!rowCount) throw new ErrorHttp(404, "No existe ese usuario.");
  res.json({ ok: true, mensaje: "Contraseña restablecida. Compártela con la persona por un medio privado." });
});

/**
 * POST /api/usuarios/:id/aprobar  { rol? }  (por defecto Cliente)
 * Activa la cuenta. Si queda como Cliente, también se activa su ficha.
 */
const aprobar = asyncHandler(async (req, res) => {
  const rol = req.body?.rol ?? "Cliente";
  if (!ROLES.includes(rol)) throw new ErrorHttp(400, "Rol no válido.", { rol: ROLES.join(", ") });
  if (rol === "Administrador") soloAdministrador(req, "Solo un Administrador puede aprobar a alguien como Administrador.");

  const usuario = await transaccion(async (db) => {
    const { rows } = await db.query("SELECT * FROM usuarios WHERE id_usuario = $1 FOR UPDATE", [req.idNumerico]);
    const u = rows[0];
    if (!u) throw new ErrorHttp(404, "No existe ese usuario.");
    if (u.aprobacion === "aprobado") throw new ErrorHttp(409, "Esta cuenta ya estaba aprobada.");

    // Como Cliente conserva la ficha que se creó al registrarse; con otro rol
    // la cuenta no va enlazada a ninguna ficha.
    const idCliente = rol === "Cliente" ? u.id_cliente : null;
    if (rol === "Cliente" && !idCliente) {
      throw new ErrorHttp(409, "Esta solicitud no tiene ficha de cliente. Apruébala con otro rol o créala desde Usuarios.");
    }
    await db.query(
      `UPDATE usuarios SET rol = $2, id_cliente = $3, estado = TRUE, aprobacion = 'aprobado',
              motivo_rechazo = NULL, revisado_en = CURRENT_TIMESTAMP
        WHERE id_usuario = $1`,
      [u.id_usuario, rol, idCliente]
    );
    if (idCliente) await db.query("UPDATE clientes SET estado = TRUE WHERE id_cliente = $1", [idCliente]);
    return { ...u, rol };
  });

  await correos.aprobado(usuario.correo, usuario.nombre, usuario.rol);
  res.json({ ok: true, mensaje: `Cuenta de ${usuario.nombre} aprobada como ${usuario.rol}. Le avisamos por correo.`, datos: await obtener(usuario.id_usuario) });
});

/** POST /api/usuarios/:id/rechazar  { motivo } */
const rechazar = asyncHandler(async (req, res) => {
  const motivo = String(req.body?.motivo ?? "").trim();
  if (motivo.length < 3) throw new ErrorHttp(400, "Escribe el motivo del rechazo.", { motivo: "Obligatorio." });

  const usuario = await transaccion(async (db) => {
    const { rows } = await db.query("SELECT * FROM usuarios WHERE id_usuario = $1 FOR UPDATE", [req.idNumerico]);
    const u = rows[0];
    if (!u) throw new ErrorHttp(404, "No existe ese usuario.");
    if (u.aprobacion !== "pendiente") throw new ErrorHttp(409, "Solo se rechazan solicitudes pendientes.");
    await db.query(
      `UPDATE usuarios SET aprobacion = 'rechazado', estado = FALSE, motivo_rechazo = $2, revisado_en = CURRENT_TIMESTAMP
        WHERE id_usuario = $1`,
      [u.id_usuario, motivo.slice(0, 250)]
    );
    return u;
  });

  await correos.rechazado(usuario.correo, usuario.nombre, motivo);
  res.json({ ok: true, mensaje: `Solicitud de ${usuario.nombre} rechazada.`, datos: await obtener(usuario.id_usuario) });
});

/**
 * GET /api/usuarios/roles — los roles que se le pueden poner a una cuenta.
 *
 * El formulario de Usuarios necesita llenar el desplegable de rol. Son los
 * tres de siempre, pero se sirven desde la API para que el día que cambien
 * no haya que tocar también la web.
 */
const roles = asyncHandler(async (_req, res) => {
  res.json({ ok: true, datos: ROLES_DEL_SISTEMA });
});

export default { listar, crear, actualizar, restablecerPassword, aprobar, rechazar, roles };
