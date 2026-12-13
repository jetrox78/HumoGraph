import "dotenv/config";
import express from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { humographRouter } from "./routes/humograph.js";

const app = express();
// 5 Mo : la limite par défaut (100 Ko) est trop basse pour importer plusieurs années de notes.
app.use(express.json({ limit: "5mb" }));
app.use("/api/humograph", humographRouter);

const dist = resolve(process.cwd(), "dist");
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get("*", (_req, res) => res.sendFile(resolve(dist, "index.html")));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`Humograph : http://localhost:${port}`));
