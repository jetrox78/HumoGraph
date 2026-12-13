// Lecture seule : copie toutes les notes dans un fichier JSON daté.
import "dotenv/config";
import { writeFileSync } from "node:fs";
import { pool } from "../server/data/db.js";

if (!pool) throw new Error("DATABASE_URL manquante dans le fichier .env");
const client = await pool.connect();
const lire = async (sql: string) => (await client.query(sql)).rows;
// Une seule transaction : toutes les tables sont lues au même instant.
await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
const data = {
  users: await lire("SELECT id, username, display_name, password_hash, created_at::text FROM humograph_users ORDER BY id"),
  entries: await lire("SELECT user_id, day::text, score::text, note, updated_at::text FROM humograph_entries ORDER BY user_id, day"),
  history: await lire("SELECT id, user_id, day::text, recorded_at::text, score::text, reason FROM humograph_entry_history ORDER BY id"),
  friendships: await lire("SELECT requester_id, addressee_id, status, created_at::text, responded_at::text FROM humograph_friendships"),
};
await client.query("COMMIT");
client.release();
await pool.end();

const fichier = `sauvegarde-humograph-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
writeFileSync(fichier, JSON.stringify(data, null, 2));
for (const [nom, lignes] of Object.entries(data)) console.log(nom, ":", lignes.length);
console.log("Écrit dans", fichier);
