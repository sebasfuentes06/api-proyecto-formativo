import modelo from "../models/metodos-pago.model.js";
import { ErrorHttp } from "../middlewares/errores.js";

/**
 * Regla compartida: qué métodos de pago se pueden usar.
 *
 * Desde que la pantalla permite agregar métodos, la lista dejó de ser fija y
 * el catálogo (tabla metodo_pago) es la única fuente de verdad. Antes esto
 * vivía repartido en tres listas de JavaScript y cuatro CHECK de la base;
 * ahora vive en un solo sitio, que es lo que permite que agregar un método
 * desde el panel funcione de verdad.
 *
 * La usan Pagos, Ventas, Pedidos y Compras.
 */

/**
 * Nota sobre el cliente: lo que la app le ofrece a un Cliente sigue siendo
 * una lista cerrada (ver METODOS_CLIENTE en pedidos.controller.js y
 * METODOS_REPORTE en ventas.service.js), y no es un olvido: cada método de
 * cliente implica un flujo propio. Un método creado desde el panel sirve
 * para que el EQUIPO registre pagos, no para aparecer solo en la app.
 */

/**
 * Por si la base todavía no tiene el catálogo.
 *
 * Una base recién creada con esquema.sql + movil.sql, sin los parches, no
 * tiene la tabla. Sin este respaldo la API dejaría de aceptar pagos, que es
 * mucho peor que el problema que resuelve el catálogo.
 */
const RESPALDO = ["efectivo", "transferencia", "nequi", "daviplata", "tarjeta", "wompi"];

let avisoDeRespaldoDado = false;

/**
 * El catálogo, o null si la tabla no existe.
 *
 * Solo se traga el error de "tabla inexistente" (42P01). Cualquier otro fallo
 * se propaga: si la base está caída, hay que enterarse, no seguir con una
 * lista de respaldo que haría pasar pagos sin validar.
 */
async function catalogoONull(db) {
  try {
    return await modelo.listarCon(db, { estado: "all" });
  } catch (error) {
    if (error.code !== "42P01") throw error;
    if (!avisoDeRespaldoDado) {
      console.warn(
        "[metodos-pago] No existe la tabla metodo_pago; se valida contra la lista fija. " +
          "Corre: npm run db:sql -- database/parche_metodos_pago.sql"
      );
      avisoDeRespaldoDado = true;
    }
    return null;
  }
}

/**
 * Corta la operación si el método no sirve para un pago nuevo.
 *
 * Distingue los dos motivos a propósito, porque se arreglan distinto:
 *   - no existe        -> 400, es un error de quien llama
 *   - existe y apagado -> 409, es una decisión del administrador
 *
 * Solo mira pagos NUEVOS: lo ya registrado con un método que después se
 * desactivó sigue siendo válido. Desactivar no es borrar historia.
 *
 * @param db      conexión de la transacción en curso, o null si no hay
 * @param codigo  método que llegó en la petición
 * @param campo   nombre del campo para el detalle del error
 */
async function asegurarMetodoUsable(db, codigo, campo = "metodo") {
  if (!codigo) return;

  const catalogo = await catalogoONull(db);

  if (!catalogo) {
    if (!RESPALDO.includes(codigo)) {
      throw new ErrorHttp(400, "Método de pago no válido.", { [campo]: `Usa uno de: ${RESPALDO.join(", ")}.` });
    }
    return;
  }

  const metodo = catalogo.find((m) => m.codigo === codigo);

  if (!metodo) {
    const activos = catalogo.filter((m) => m.estado).map((m) => m.codigo);
    throw new ErrorHttp(400, "Método de pago no válido.", { [campo]: `Usa uno de: ${activos.join(", ")}.` });
  }

  if (!metodo.estado) {
    throw new ErrorHttp(409, `${metodo.nombre} está desactivado como método de pago.`, {
      [campo]: "Un administrador lo desactivó. Elige otro método o vuelve a activarlo en Métodos de pago."
    });
  }
}

export { asegurarMetodoUsable, RESPALDO };
