// Recharge une sauvegarde dans une base NEUVE (refuse si des comptes existent déjà).
import "dotenv/config";
import { readFileSync } from "node:fs";
import { pool } from "../server/data/db.js";
import { humographStore } from "../server/data/humographStore.js";

const fichier = process.argv[2];
if (!pool || !fichier) throw new Error("Usage : npm run restauration -- sauvegarde.json (avec DATABASE_URL)");
const data = JSON.parse(readFileSync(fichier, "utf8"));
await humographStore.getUserByToken("-"); // crée les tables si besoin

const client = await pool.connect();
try {
  await client.query("BEGIN");
  const { rows } = await client.query("SELECT COUNT(*)::int AS n FROM humograph_users");
  if (rows[0].n > 0) throw new Error("La base contient déjà des comptes : rien n'a été modifié.");

  const tables = [
    ["humograph_users", data.users],
    ["humograph_entries", data.entries],
    ["humograph_entry_history", data.history],
    ["humograph_friendships", data.friendships],
  ] as const;
  for (const [table, lignes] of tables) {
    for (const ligne of lignes) {
      const cols = Object.keys(ligne);
      await client.query(
        `INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")})`,
        Object.values(ligne),
      );
    }
    console.log(table, ":", lignes.length);
  }
  for (const table of ["humograph_users", "humograph_entry_history"]) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence('${table}','id'), COALESCE(MAX(id),1), MAX(id) IS NOT NULL) FROM ${table}`,
    );
  }
  await client.query("COMMIT");
  console.log("Restauration terminée.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
