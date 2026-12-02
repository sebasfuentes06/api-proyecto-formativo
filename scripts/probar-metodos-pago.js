/**
 * Prueba de Métodos de pago: el listado, el cambio de estado y —lo que de
 * verdad importa— que desactivar un método impida usarlo en pagos nuevos.
 *
 *     npm run test:metodos-pago
 *     API_URL=http://localhost:3000 npm run test:metodos-pago
 *
 * Variables:
 *   API_URL                        a qué API apuntar (por defecto localhost:3000)
 *   ADMIN_CORREO / ADMIN_PASSWORD  credenciales del administrador
 *
 * IMPORTANTE: crea una venta y abonos, y apaga y vuelve a prender un método.
 * Úsalo contra la base de pruebas, nunca contra producción.
 *
 * Cada caso dice qué espera antes de ejecutarse: si el comportamiento cambia,
 * la línea deja de cuadrar en vez de pasar por inercia.
 */
const BASE = (process.env.API_URL ?? "http://localhost:3000").replace(/\/$/, "") + "/api";
const CORREO = process.env.ADMIN_CORREO ?? "admin@essence.com";
const CLAVE = process.env.ADMIN_PASSWORD ?? "Essence2026*";

let token = null;
let ok = 0;
let fallos = 0;

function comprobar(titulo, condicion, detalle) {
  if (condicion) {
    ok++;
    console.log(`  ✓ ${titulo}`);
  } else {
    fallos++;
    console.log(`  ✗ ${titulo}`);
    if (detalle !== undefined) console.log(`      recibido: ${JSON.stringify(detalle).slice(0, 220)}`);
  }
}

async function pedir(metodo, ruta, cuerpo, { sinToken = false } = {}) {
  const res = await fetch(`${BASE}${ruta}`, {
    method: metodo,
    headers: {
      "Content-Type": "application/json",
      ...(token && !sinToken ? { Authorization: `Bearer ${token}` } : {})
    },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  });
  let datos = null;
  try { datos = await res.json(); } catch { /* sin cuerpo */ }
  return { estado: res.status, cuerpo: datos };
}

async function main() {
  console.log(`\nProbando Métodos de pago contra ${BASE}`);
  console.log("\nSesión");
  console.log("------");
  let r = await pedir("POST", "/auth/login", { correo: CORREO, password: CLAVE });
  comprobar("login del administrador: 200", r.estado === 200, r.cuerpo);
  token = r.cuerpo?.datos?.token ?? r.cuerpo?.token;
  if (!token) { console.log("\nSin token no se puede seguir. Revisa ADMIN_CORREO / ADMIN_PASSWORD.\n"); process.exit(1); }

  console.log("\nListado");
  console.log("-------");
  r = await pedir("GET", "/metodos-pago", undefined, { sinToken: true });
  comprobar("sin sesión: 401", r.estado === 401, r.cuerpo);

  r = await pedir("GET", "/metodos-pago?estado=all");
  comprobar("estado=all: 200", r.estado === 200, r.cuerpo);
  const todos = r.cuerpo?.datos ?? [];
  comprobar("devuelve los 6 métodos", todos.length === 6, todos.map((m) => m.codigo));
  comprobar("trae los campos que la web espera",
    todos.every((m) => "id_metodo_pago" in m && "codigo" in m && "nombre" in m && typeof m.estado === "boolean"),
    todos[0]);
  comprobar("vienen ordenados por 'orden'", todos[0]?.codigo === "efectivo" && todos[5]?.codigo === "wompi",
    todos.map((m) => m.codigo));

  r = await pedir("GET", "/metodos-pago");
  comprobar("sin filtro devuelve solo activos (6 de 6 por ahora)", r.cuerpo?.datos?.length === 6);

  r = await pedir("GET", "/metodos-pago?estado=inventado");
  comprobar("filtro inválido: 400", r.estado === 400, r.cuerpo);

  console.log("\nCambio de estado");
  console.log("----------------");
  const nequi = todos.find((m) => m.codigo === "nequi");

  r = await pedir("PATCH", `/metodos-pago/${nequi.id_metodo_pago}/estado`, { estado: "false" });
  comprobar("estado como texto: 400 (no se acepta)", r.estado === 400, r.cuerpo);

  r = await pedir("PATCH", `/metodos-pago/${nequi.id_metodo_pago}/estado`, {});
  comprobar("sin estado: 400", r.estado === 400, r.cuerpo);

  r = await pedir("PATCH", "/metodos-pago/9999/estado", { estado: false });
  comprobar("id inexistente: 404", r.estado === 404, r.cuerpo);

  r = await pedir("PATCH", "/metodos-pago/abc/estado", { estado: false });
  comprobar("id no numérico: 400", r.estado === 400, r.cuerpo);

  r = await pedir("PATCH", `/metodos-pago/${nequi.id_metodo_pago}/estado`, { estado: false });
  comprobar("desactivar Nequi: 200", r.estado === 200, r.cuerpo);
  comprobar("devuelve el método ya actualizado", r.cuerpo?.datos?.estado === false, r.cuerpo?.datos);

  r = await pedir("GET", "/metodos-pago");
  comprobar("ahora los activos son 5", r.cuerpo?.datos?.length === 5, r.cuerpo?.datos?.map((m) => m.codigo));
  comprobar("Nequi ya no aparece entre los activos",
    !r.cuerpo?.datos?.some((m) => m.codigo === "nequi"));

  console.log("\nEl bloqueo: desactivar tiene que impedir el pago");
  console.log("------------------------------------------------");

  // Hace falta una venta con saldo para intentar abonarle.
  const clientes = await pedir("GET", "/clientes?porPagina=1");
  const idCliente = (clientes.cuerpo?.datos ?? [])[0]?.id_cliente;
  const productos = await pedir("GET", "/productos?porPagina=1");
  const producto = (productos.cuerpo?.datos ?? [])[0];
  comprobar("hay datos de ejemplo para armar una venta", Boolean(idCliente && producto),
    { idCliente, producto: producto?.id_producto });

  r = await pedir("POST", "/ventas", {
    id_cliente: idCliente,
    canal: "punto_fisico",
    metodo_pago: "efectivo",
    items: [{ id_producto: producto.id_producto, cantidad: 1 }]
  });
  comprobar("venta con método activo: 201", r.estado === 201, r.cuerpo);
  const idVenta = r.cuerpo?.datos?.id_venta;

  r = await pedir("POST", "/pagos", { id_venta: idVenta, monto: 1000, metodo: "nequi" });
  comprobar("abono con método DESACTIVADO: 409", r.estado === 409, r.cuerpo);
  // La API pone el texto del fallo en `error`, no en `mensaje`: ese es el
  // campo que el cliente web muestra. La primera versión de esta prueba
  // miraba el campo equivocado y marcaba un fallo que no existía.
  comprobar("el mensaje nombra el método", /Nequi/i.test(r.cuerpo?.error ?? ""), r.cuerpo);

  r = await pedir("POST", "/pagos", { id_venta: idVenta, monto: 1000, metodo: "efectivo" });
  comprobar("abono con método activo: 201", r.estado === 201, r.cuerpo);

  r = await pedir("POST", "/ventas", {
    id_cliente: idCliente,
    canal: "punto_fisico",
    metodo_pago: "nequi",
    items: [{ id_producto: producto.id_producto, cantidad: 1 }]
  });
  comprobar("venta con método desactivado: 409", r.estado === 409, r.cuerpo);

  r = await pedir("POST", "/pedidos", {
    id_cliente: idCliente,
    canal: "whatsapp",
    metodo_pago: "nequi",
    items: [{ id_producto: producto.id_producto, cantidad: 1 }]
  });
  comprobar("pedido con método desactivado: 409", r.estado === 409, r.cuerpo);


  console.log("\nAgregar un método nuevo");
  console.log("-----------------------");
  r = await pedir("POST", "/metodos-pago", { nombre: "PSE" });
  comprobar("sin código: 400", r.estado === 400, r.cuerpo);

  r = await pedir("POST", "/metodos-pago", { codigo: "PSE Colombia", nombre: "PSE" });
  comprobar("código con espacios y mayúsculas: 400", r.estado === 400, r.cuerpo);

  r = await pedir("POST", "/metodos-pago", { codigo: "p", nombre: "PSE" });
  comprobar("código de una letra: 400", r.estado === 400, r.cuerpo);

  r = await pedir("POST", "/metodos-pago", { codigo: "pse", nombre: "" });
  comprobar("sin nombre: 400", r.estado === 400, r.cuerpo);

  r = await pedir("POST", "/metodos-pago", { codigo: "efectivo", nombre: "Otro efectivo" });
  comprobar("código repetido: 409", r.estado === 409, r.cuerpo);

  r = await pedir("POST", "/metodos-pago", { codigo: "pse", nombre: "PSE" });
  comprobar("crear PSE: 201", r.estado === 201, r.cuerpo);
  const pse = r.cuerpo?.datos;
  comprobar("nace activo", pse?.estado === true, pse);
  comprobar("queda de último en la lista",
    (await pedir("GET", "/metodos-pago?estado=all")).cuerpo?.datos?.slice(-1)[0]?.codigo === "pse");

  console.log("\nQue el método nuevo SIRVA (esto es lo que prueba que el CHECK se fue)");
  console.log("--------------------------------------------------------------------");
  r = await pedir("POST", "/ventas", {
    id_cliente: idCliente,
    canal: "punto_fisico",
    metodo_pago: "pse",
    items: [{ id_producto: producto.id_producto, cantidad: 1 }]
  });
  comprobar("venta pagada con PSE: 201", r.estado === 201, r.cuerpo);
  const ventaPse = r.cuerpo?.datos?.id_venta;

  r = await pedir("POST", "/pagos", { id_venta: ventaPse, monto: 1000, metodo: "pse" });
  comprobar("abono con PSE: 201", r.estado === 201, r.cuerpo);

  r = await pedir("POST", "/pagos", { id_venta: ventaPse, monto: 1000, metodo: "inventado" });
  comprobar("método que NO está en el catálogo: 400", r.estado === 400, r.cuerpo);

  r = await pedir("PATCH", `/metodos-pago/${pse.id_metodo_pago}/estado`, { estado: false });
  comprobar("desactivar PSE: 200", r.estado === 200, r.cuerpo);

  r = await pedir("POST", "/pagos", { id_venta: ventaPse, monto: 1000, metodo: "pse" });
  comprobar("PSE desactivado ya no se acepta: 409", r.estado === 409, r.cuerpo);
  comprobar("el 409 y el 400 se distinguen (motivos distintos, arreglos distintos)",
    /desactivado/i.test(r.cuerpo?.error ?? ""), r.cuerpo?.error);

  console.log("\nReactivar");
  console.log("---------");
  r = await pedir("PATCH", `/metodos-pago/${nequi.id_metodo_pago}/estado`, { estado: true });
  comprobar("reactivar Nequi: 200", r.estado === 200, r.cuerpo);

  r = await pedir("POST", "/pagos", { id_venta: idVenta, monto: 1000, metodo: "nequi" });
  comprobar("ya reactivado, el abono por Nequi pasa: 201", r.estado === 201, r.cuerpo);

  console.log(`\n${ok} pasaron, ${fallos} fallaron\n`);
  process.exit(fallos ? 1 : 0);
}

main().catch((e) => {
  console.error("\nLa prueba se cayó:", e.message, "\n");
  process.exit(1);
});
