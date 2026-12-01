import modelo from "../models/metodos-pago.model.js";
import { ErrorHttp } from "../middlewares/errores.js";

/**
 * Regla compartida: un método desactivado no se acepta en pagos nuevos.
 *
 * Vive aparte del modelo porque la usan Pagos, Ventas, Pedidos y Compras, y
 * aparte del controlador porque no sabe nada de HTTP más allá del error que
 * lanza.
 */

/**
 * Corta la operación si el método está desactivado.
 *
 * Dos decisiones que conviene entender:
 *
 * 1. Si el código NO está en la tabla, deja pasar. El catálogo manda sobre lo
 *    que ofrece, no sobre lo que existe: de eso ya se encargan los CHECK de la
 *    base y las listas METODOS_* del servicio. Si esta función bloqueara lo
 *    desconocido, una base a la que todavía no se le aplicó el parche dejaría
 *    de aceptar pagos, que es mucho peor que el problema que resuelve.
 *
 * 2. Solo mira pagos NUEVOS. Lo ya registrado con un método que después se
 *    desactivó sigue siendo válido: desactivar no es borrar historia.
 *
 * @param db      conexión de la transacción en curso
 * @param codigo  método que llegó en la petición
 * @param campo   nombre del campo para el detalle del error ("metodo" o "metodo_pago")
 */
async function asegurarMetodoActivo(db, codigo, campo = "metodo") {
  if (!codigo) return;

  const metodo = await modelo.obtenerPorCodigo(db, codigo);
  if (!metodo || metodo.estado) return;

  throw new ErrorHttp(409, `${metodo.nombre} está desactivado como método de pago.`, {
    [campo]: "Un administrador lo desactivó. Elige otro método o vuelve a activarlo en Métodos de pago."
  });
}

export { asegurarMetodoActivo };
