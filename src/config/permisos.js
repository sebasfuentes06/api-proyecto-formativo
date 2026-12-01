/**
 * Permisos de la API y de la web: "<módulo>.<acción>".
 *
 * Cada rol trae un juego por defecto (POR_ROL). El Administrador puede
 * ajustarle los permisos a una persona concreta (columna usuarios.permisos):
 *   - NULL  -> usa los del rol
 *   - lista -> usa exactamente esa lista
 * El Administrador siempre tiene todos (no se le pueden quitar, así nadie
 * se queda sin poder administrar el sistema). Un Cliente solo puede tener
 * permisos de cliente.
 */

const TODOS = [
  "dashboard.view",
  "catalog.view", "catalog.edit",
  "products.view", "products.create", "products.edit", "products.delete",
  "categories.view", "categories.create", "categories.edit", "categories.delete",
  "sales.view", "sales.create", "sales.edit", "sales.delete", "sales.cancel", "sales.own",
  "orders.view", "orders.create", "orders.edit", "orders.delete", "orders.status", "orders.convert", "orders.cancel", "orders.own",
  "payments.view", "payments.create", "payments.edit", "payments.delete", "payments.statement", "payments.own",
  "purchases.view", "purchases.create", "purchases.edit", "purchases.delete",
  "customers.view", "customers.create", "customers.edit", "customers.delete", "customers.toggle",
  "suppliers.view", "suppliers.create", "suppliers.edit", "suppliers.delete", "suppliers.toggle",
  "users.view", "users.create", "users.edit", "users.delete",
  "roles.view",
  "data.export",
  "profile.view", "profile.edit"
];

const POR_ROL = {
  Administrador: TODOS.filter((p) => !p.endsWith(".own") && p !== "orders.cancel"),
  Vendedor: [
    "dashboard.view",
    "catalog.view",
    "products.view",
    "categories.view",
    "sales.view", "sales.create", "sales.own",
    "orders.view", "orders.own", "orders.create", "orders.edit", "orders.delete", "orders.convert",
    "payments.view", "payments.own", "payments.create", "payments.statement",
    "purchases.view",
    "customers.view", "customers.create", "customers.edit",
    "suppliers.view",
    "data.export",
    "profile.view", "profile.edit"
  ],
  Cliente: [
    "dashboard.view",
    "catalog.view",
    "orders.view", "orders.own", "orders.create", "orders.cancel",
    "payments.view", "payments.own", "payments.statement",
    "profile.view", "profile.edit"
  ]
};

/** Los que se le pueden asignar a una persona según su rol. */
function asignablesPara(rol) {
  if (rol === "Cliente") return POR_ROL.Cliente;
  if (rol === "Vendedor") return TODOS.filter((p) => p !== "orders.cancel" && !p.endsWith(".own"));
  return POR_ROL.Administrador;
}

/** Permisos que de verdad tiene una persona. */
function permisosEfectivos(rol, personalizados) {
  if (rol === "Administrador") return POR_ROL.Administrador;
  // El Cliente siempre tiene los permisos de su rol (no se personalizan).
  if (rol === "Cliente" || !Array.isArray(personalizados)) return POR_ROL[rol] ?? [];
  const validos = asignablesPara(rol);
  // Los permisos de "solo lo suyo" y el perfil van siempre con el rol.
  const fijos = (POR_ROL[rol] ?? []).filter((p) => p.endsWith(".own") || p.startsWith("profile."));
  return [...new Set([...fijos, ...personalizados.filter((p) => validos.includes(p))])];
}


/**
 * Etiquetas para mostrar los permisos en pantalla.
 *
 * Son las mismas que la web tiene en shared/auth/roles.js. Están repetidas a
 * propósito: la API no puede importar del frontend, y la pantalla de Roles
 * necesita que el catálogo llegue ya con nombre y módulo. Si se cambia una
 * etiqueta aquí, conviene cambiarla también allá.
 */
const MODULOS = {
  dashboard: "Dashboard",
  catalog: "Catálogo",
  products: "Productos",
  categories: "Categorías",
  sales: "Ventas",
  orders: "Pedidos",
  payments: "Pagos",
  purchases: "Compras",
  customers: "Clientes",
  suppliers: "Proveedores",
  users: "Usuarios",
  roles: "Roles",
  data: "Exportar datos",
  profile: "Mi perfil"
};

const ACCIONES_PERMISO = {
  view: "ver",
  create: "crear",
  edit: "editar",
  delete: "eliminar",
  toggle: "activar/desactivar",
  own: "solo lo suyo",
  status: "cambiar estado",
  convert: "convertir en venta",
  cancel: "cancelar/anular",
  statement: "estado de cuenta",
  export: "Excel y PDF"
};

/**
 * El catálogo completo con la forma que espera la pantalla de Roles:
 * { id, name, module }. El id es la clave real del permiso, que es contra lo
 * que se comparan los permisos de cada rol.
 */
function catalogo() {
  return TODOS.map((clave) => {
    const [modulo, accion] = clave.split(".");
    const etiquetaModulo = MODULOS[modulo] ?? modulo;
    const etiquetaAccion = ACCIONES_PERMISO[accion] ?? accion;
    return { id: clave, name: `${etiquetaModulo}: ${etiquetaAccion}`, module: etiquetaModulo, action: etiquetaAccion };
  });
}

/** Los roles que existen. Son fijos: los limita el CHECK de usuarios.rol. */
const ROLES_DEL_SISTEMA = [
  { id: 1, name: "Administrador", description: "Acceso completo a todas las funcionalidades del sistema." },
  { id: 2, name: "Vendedor", description: "Ventas, pedidos, abonos y gestión de clientes." },
  { id: 3, name: "Cliente", description: "Cuenta de cliente: catálogo, sus pedidos y sus pagos." }
];

export { TODOS, POR_ROL, MODULOS, ACCIONES_PERMISO, ROLES_DEL_SISTEMA, catalogo, asignablesPara, permisosEfectivos };
