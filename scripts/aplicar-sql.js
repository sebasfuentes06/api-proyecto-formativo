/**
 * Ejecuta un archivo .sql contra la base configurada en .env.
 *
 *     npm run db:sql -- database/parche_metodos_pago.sql
 *
 * Existe porque `psql` no siempre está en el PATH de Windows: el instalador
 * de PostgreSQL no lo agrega salvo que se marque la casilla. Este script usa
 * el mismo pool y el mismo .env que la API, así que si la API arranca, esto
 * también funciona.
 *
 * Muestra los NOTICE del servidor —los bloques DO los usan para avisar qué
 * hicieron o por qué no— y pinta las tablas que devuelvan los SELECT finales,
 * que es como se comprueba que el parche quedó aplicado.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db/pool.js";
import { env } from "../src/config/env.js";

const aquí = path.dirname(fileURLToPath(import.meta.url));

/**
 * A qué base apunta esto, en texto legible y SIN la contraseña.
 *
 * Se imprime antes de tocar nada: la misma orden sirve para el PostgreSQL de
 * tu equipo y para el de la nube, y la diferencia entre los dos no se nota
 * hasta que ya es tarde.
 */
function describirDestino() {
  if (!env.db.connectionString) {
    return `${env.db.database} en ${env.db.host}:${env.db.port}`;
  }
  try {
    const url = new URL(env.db.connectionString);
    return `${url.pathname.replace(/^\//, "") || "(sin nombre)"} en ${url.hostname}`;
  } catch {
    return `DATABASE_URL NO PARECE UNA CADENA VÁLIDA`;
  }
}

function pintar(resultado) {
  if (resultado?.rows?.length) console.table(resultado.rows);
}

async function main() {
  const argumento = process.argv[2];
  if (!argumento) {
    console.error("\nFalta el archivo. Ejemplo:");
    console.error("  npm run db:sql -- database/parche_metodos_pago.sql\n");
    process.exit(1);
  }

  // Se admite la ruta tal como la escribas, relativa a donde estés parado o
  // a la raíz del proyecto.
  const candidatos = [
    path.resolve(process.cwd(), argumento),
    path.resolve(aquí, "..", argumento),
    path.resolve(aquí, argumento)
  ];

  let ruta = null;
  let sql = null;
  for (const candidato of candidatos) {
    try {
      sql = await readFile(candidato, "utf8");
      ruta = candidato;
      break;
    } catch {
      /* se prueba el siguiente */
    }
  }

  if (!sql) {
    console.error(`\nNo encontré "${argumento}". Probé en:`);
    for (const c of candidatos) console.error(`  ${c}`);
    console.error("");
    process.exit(1);
  }

  console.log(`\nArchivo: ${ruta}`);
  console.log(`Base:    ${describirDestino()}\n`);

  const client = await pool.connect();

  // Sin este listener los RAISE NOTICE no se ven y el parche parecería no
  // decir nada, que es justo lo contrario de lo que pasa.
  client.on("notice", (aviso) => {
    const texto = (aviso.message ?? "").trimEnd();
    if (texto) console.log(`  ${texto}`);
  });

  try {
    const resultado = await client.query(sql);
    if (Array.isArray(resultado)) resultado.forEach(pintar);
    else pintar(resultado);
    console.log("\nListo.\n");
  } catch (error) {
    console.error(`\nEl SQL falló: ${error.message}`);
    if (error.position) console.error(`Posición en el archivo: ${error.position}`);
    if (error.hint) console.error(`Pista: ${error.hint}`);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(async (error) => {
  console.error("\nNo se pudo conectar:", error.message, "\n");
  try { await pool.end(); } catch { /* ya estaba cerrado */ }
  process.exit(1);
});
