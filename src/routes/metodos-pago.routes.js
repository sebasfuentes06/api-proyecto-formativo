import { Router } from "express";
import controlador from "../controllers/metodos-pago.controller.js";
import { validarId } from "../middlewares/validar.js";
import { exigirPermiso } from "../middlewares/auth.js";

/**
 * Rutas de Métodos de pago. La sesión se exige en routes/index.js.
 *
 * Los permisos son los mismos de Pagos y Abonos, y eso es deliberado: quien
 * puede registrar abonos necesita leer la lista para llenar el formulario
 * (payments.view), y decidir qué medios se ofrecen es parte de administrar
 * los pagos (payments.edit). La web protege su pantalla con payments.edit,
 * así que las dos puntas quedan pidiendo lo mismo.
 */
const router = Router();

router.get("/", exigirPermiso("payments.view"), controlador.listar);
router.post("/", exigirPermiso("payments.edit"), controlador.crear);
router.patch("/:id/estado", exigirPermiso("payments.edit"), validarId, controlador.cambiarEstado);

export default router;
