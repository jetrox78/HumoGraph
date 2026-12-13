# Humograph (version isolée)

Les notes ne sont PAS dans ce dossier : elles sont dans la base PostgreSQL.

1. Installer Node 22 ou plus, puis `npm install`
2. Copier `.env.example` en `.env` et remplir `DATABASE_URL`
3. **Sauvegarder d'abord** : `npm run sauvegarde`
4. En local : `npm run dev` puis ouvrir http://localhost:5173
5. En ligne : `npm run build` puis `npm start` (avec `NODE_ENV=production`)

Restaurer dans une base neuve : `npm run restauration -- sauvegarde-humograph-....json`

Le fichier de sauvegarde contient les notes privées et les mots de passe chiffrés
(hachés) : ne pas le partager ni l'envoyer à une IA.
