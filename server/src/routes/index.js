import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function buildApiRouter() {
  const router = Router();
  const files = fs.readdirSync(__dirname);

  for (const file of files) {
    if (file === 'index.js' || !file.endsWith('.js')) continue;

    const filePath = path.join(__dirname, file);
    const fileUrl = pathToFileURL(filePath).href;
    const routeModule = await import(fileUrl);
    const routeHandler = routeModule.default;

    if (typeof routeHandler !== 'function') {
      console.error(`[CRITICAL] Route file "${file}" exported:`, routeHandler);
      continue;
    }

    const routeName = file.replace('.routes.js', '').replace('.js', '');
    console.log(`Mounting route: /${routeName} from ${file}`);
    router.use(`/${routeName}`, routeHandler);
  }

  return router;
}
