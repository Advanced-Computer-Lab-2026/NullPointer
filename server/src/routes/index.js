import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const routesDir = path.dirname(fileURLToPath(import.meta.url));

export async function buildApiRouter() {
  const router = Router();
  const files = fs
    .readdirSync(routesDir)
    .filter((f) => f.endsWith('.routes.js'))
    .sort();

  for (const file of files) {
    const name = file.replace('.routes.js', '');
    const mod = await import(pathToFileURL(path.join(routesDir, file)).href);
    router.use(`/${name}`, mod.default);
  }

  return router;
}