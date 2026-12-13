import pg from "pg";

const { Pool } = pg;

/**
 * Connexion à la base Postgres (ex: Neon) utilisée pour stocker durablement
 * le contenu du quiz (catégories + questions). Si DATABASE_URL n'est pas
 * défini, cette valeur reste `null` et le service de contenu retombe
 * automatiquement sur le stockage fichier local (pratique en développement).
 */
export const databaseUrl = process.env.DATABASE_URL?.trim() || undefined;

export const pool = databaseUrl
  ? new Pool({
      connectionString: databaseUrl,
      // Neon / Supabase / Render Postgres exigent une connexion chiffrée.
      // rejectUnauthorized: false évite d'avoir à fournir le certificat CA.
      ssl: { rejectUnauthorized: false },
    })
  : null;

// IMPORTANT : pg émet un événement "error" sur le pool quand un client idle
// perd sa connexion (ex : Neon qui coupe les connexions inactives après un
// moment). Sans listener, Node.js traite ça comme une exception non gérée et
// fait planter tout le process (crash + redémarrage en boucle sur Render).
// On se contente donc de logger l'erreur : le pool retire lui-même le client
// fautif et en recrée un autre à la prochaine requête.
pool?.on("error", (err) => {
  console.error("[db] Erreur sur un client idle du pool Postgres :", err.message);
});

export function isDatabaseConfigured(): boolean {
  return pool !== null;
}
