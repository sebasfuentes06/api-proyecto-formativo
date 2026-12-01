import { Router } from "express";
import controlador from "../controllers/roles.controller.js";
import { exigirPermiso } from "../middlewares/auth.js";

/**
 * Rutas de Roles. La sesión se exige en routes/index.js.
 *
 * `/permisos` va ANTES que cualquier ruta con parámetro: si algún día se
 * agrega un `/:id`, Express tomaría "permisos" como un id y nunca llegaría
 * aquí. Es un error que no da señales hasta que alguien lo prueba.
 */
const router = Router();

router.get("/permisos", exigirPermiso("roles.view"), controlador.permisos);
router.get("/", exigirPermiso("roles.view"), controlador.listar);

export default router;
