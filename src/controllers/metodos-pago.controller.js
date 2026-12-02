import modelo from "../models/metodos-pago.model.js";
import { ErrorHttp, asyncHandler } from "../middlewares/errores.js";

/**
 * Controlador de Métodos de pago.
 *
 * Se puede listar, agregar y prender o apagar. No se puede BORRAR, y eso sí
 * es a propósito: un método borrado dejaría huérfanos los pagos que lo
 * usaron, y el historial contable no se toca. Para dejar de ofrecer un
 * método se desactiva, que es justo para lo que está el interruptor.
 */

/**
 * El código es lo que se guarda en cada pago y lo que compara la API, así que
 * se limita a minúsculas, números y guión bajo: ni espacios, ni tildes, ni
 * mayúsculas. Un código con eñe o con espacio funcionaría hoy y daría guerra
 * el día que alguien lo escriba a mano o lo mande por una URL.
 */
const CODIGO_VALIDO = /^[a-z][a-z0-9_]{1,19}$/;

const ESTADOS = ["active", "inactive", "all"];

/** GET /api/metodos-pago?estado=active|inactive|all */
const listar = asyncHandler(async (req, res) => {
  const estado = req.query.estado ?? "active";
  if (!ESTADOS.includes(estado)) {
    throw new ErrorHttp(400, "Filtro de estado no válido.", { estado: `Usa uno de: ${ESTADOS.join(", ")}.` });
  }

  const datos = await modelo.listar({ estado });
  res.json({ ok: true, datos });
});

/** PATCH /api/metodos-pago/:id/estado  { estado: true | false } */
const cambiarEstado = asyncHandler(async (req, res) => {
  const { estado } = req.body ?? {};

  // Se exige un booleano de verdad. Aceptar "false" (texto) sería peor que
  // rechazarlo: una cadena no vacía es verdadera en JavaScript, así que
  // intentar desactivar terminaría activando.
  if (typeof estado !== "boolean") {
    throw new ErrorHttp(400, "Indica si el método queda activo.", {
      estado: "Envía true o false (booleano, sin comillas)."
    });
  }

  const metodo = await modelo.cambiarEstado(req.idNumerico, estado);
  if (!metodo) throw new ErrorHttp(404, "No existe un método de pago con ese id.");

  res.json({
    ok: true,
    mensaje: `${metodo.nombre} quedó ${metodo.estado ? "activo" : "desactivado"}.`,
    datos: metodo
  });
});

/** POST /api/metodos-pago  { codigo, nombre } */
const crear = asyncHandler(async (req, res) => {
  const codigo = String(req.body?.codigo ?? "").trim().toLowerCase();
  const nombre = String(req.body?.nombre ?? "").trim();
  const errores = {};

  if (!codigo) errores.codigo = "Escribe el código.";
  else if (!CODIGO_VALIDO.test(codigo)) {
    errores.codigo = "Entre 2 y 20 caracteres: minúsculas, números y guión bajo, empezando por letra.";
  }
  if (!nombre) errores.nombre = "Escribe el nombre que verá la gente.";
  else if (nombre.length > 50) errores.nombre = "Máximo 50 caracteres.";

  if (Object.keys(errores).length) throw new ErrorHttp(400, "Revisa los datos del método.", errores);

  // Se consulta antes de insertar para poder explicar el motivo. Si se dejara
  // fallar al UNIQUE, el mensaje sería un error de PostgreSQL que no le dice
  // nada a quien está usando la pantalla.
  const existente = await modelo.obtenerPorCodigo(null, codigo);
  if (existente) {
    throw new ErrorHttp(409, `El código "${codigo}" ya lo usa ${existente.nombre}.`, {
      codigo: existente.estado ? "Ya existe y está activo." : "Ya existe, pero está desactivado: actívalo en la lista."
    });
  }

  const metodo = await modelo.crear({ codigo, nombre });
  res.status(201).json({ ok: true, mensaje: `${metodo.nombre} quedó disponible.`, datos: metodo });
});

export default { listar, crear, cambiarEstado };
