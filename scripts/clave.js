/**
 * Cambia la contraseña de una cuenta que YA existe.
 *
 *     npm run clave -- admin@essence.com
 *     npm run clave -- admin@essence.com "LaQueYoElija2026*"
 *
 * Hace falta porque `asegurarAdministrador()` y `db:usuarios-demo` solo crean
 * la cuenta si no existe: a propósito no le pisan la contraseña a nadie. Eso
 * está bien para sembrar, pero deja sin salida el caso de "esta cuenta quedó
 * con la contraseña de ejemplo y hay que cambiarla ya".
 *
 * Sin el segundo argumento genera una contraseña aleatoria y la imprime UNA
 * vez en esta terminal. No la escribe en ningún archivo ni la manda a ningún
 * lado: cópiala en el momento.
 *
 * Imprime contra qué servidor está trabajando antes de tocar nada, porque la
 * misma orden sirve para tu PostgreSQL local y para la base en la nube, y la
 * diferencia entre las dos no se nota hasta que ya es tarde.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { pool, query } from "../src/db/pool.js";

/** Contraseña legible pero no adivinable: 4 bloques de 4 caracteres. */
function generarClave() {
  const alfabeto = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(16);
  const letras = [...bytes].map((b) => alfabeto[b % alfabeto.length]);
  return [0, 4, 8, 12].map((i) => letras.slice(i, i + 4).join("")).join("-");
}

/** A qué servidor apunta esto, sin revelar la contraseña de la conexión. */
function describirDestino() {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) return `${process.env.PGDATABASE ?? "essence_api"} en ${process.env.PGHOST ?? "localhost"}`;
  try {
    const u = new URL(url);
    return `${u.pathname.replace(/^\//, "") || "(sin nombre)"} en ${u.hostname}`;
  } catch {
    return `DATABASE_URL no parece una cadena válida`;
  }
}

async function main() {
  const correo = (process.argv[2] ?? "").trim().toLowerCase();
  const claveDada = process.argv[3];

  if (!correo) {
    console.error("\nFalta el correo. Ejemplo:");
    console.error("  npm run clave -- admin@essence.com\n");
    process.exit(1);
  }

  if (claveDada !== undefined && claveDada.length < 8) {
    console.error("\nEsa contraseña tiene menos de 8 caracteres. Usa una más larga,");
    console.error("o no pases ninguna y deja que el script genere una.\n");
    process.exit(1);
  }

  console.log(`\nBase:   ${describirDestino()}`);
  console.log(`Cuenta: ${correo}`);

  const { rows } = await query(
    "SELECT id_usuario, nombre, rol, estado FROM usuarios WHERE correo = $1",
    [correo]
  );

  if (!rows[0]) {
    console.error(`\nNo existe ninguna cuenta con ese correo en esta base.`);
    console.error(`Revisa que estés apuntando a la base correcta (mira la línea "Base:" de arriba).\n`);
    await pool.end();
    process.exit(1);
  }

  const usuario = rows[0];
  console.log(`Titular: ${usuario.nombre} (${usuario.rol})`);

  const clave = claveDada ?? generarClave();
  const hash = await bcrypt.hash(clave, 10);
  await query("UPDATE usuarios SET password_hash = $2 WHERE id_usuario = $1", [usuario.id_usuario, hash]);

  // Se vuelve a leer y se verifica contra bcrypt: que el UPDATE no haya
  // fallado en silencio es justo lo que no se puede dar por sentado aquí.
  const { rows: despues } = await query("SELECT password_hash FROM usuarios WHERE id_usuario = $1", [usuario.id_usuario]);
  const quedoBien = await bcrypt.compare(clave, despues[0].password_hash);

  if (!quedoBien) {
    console.error("\nEl UPDATE corrió pero la contraseña nueva no valida. No confíes en este resultado.\n");
    await pool.end();
    process.exit(1);
  }

  console.log("\nListo, contraseña cambiada y verificada.");
  if (!claveDada) {
    console.log("\n   Nueva contraseña:  " + clave);
    console.log("\nCópiala ahora: no queda guardada en ningún archivo.");
  }
  console.log("");

  await pool.end();
}

main().catch(async (error) => {
  console.error("\nFalló:", error.message, "\n");
  try { await pool.end(); } catch { /* ya estaba cerrado */ }
  process.exit(1);
});
