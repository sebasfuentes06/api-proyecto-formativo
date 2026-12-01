import modelo from "../models/metodos-pago.model.js";
import { ErrorHttp, asyncHandler } from "../middlewares/errores.js";

/**
 * Controlador de Métodos de pago.
 *
 * La pantalla del panel solo lista y prende o apaga: no se crean ni se borran
 * métodos desde la interfaz. Y es a propósito — cada código tiene que estar
 * respaldado por los CHECK de la base y por las listas del servicio de ventas,
 * así que agregar uno nuevo es un cambio de código y de esquema, no algo que
 * se deba poder hacer con un botón.
 */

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

export default { listar, cambiarEstado };
