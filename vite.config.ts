import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
// One canonical asset directory serves development and offline production preview.
function projectAssets(): Plugin {
 const assetRoot = resolve(process.cwd(), 'assets');
 const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
  // Vite transforms imported JSON into JavaScript. Let its module pipeline own
  // these requests; raw game asset requests continue to use the canonical file.
  if(new URL(req.url||'/', 'http://localhost').searchParams.has('import')){next();return;}
  let name: string;
  try { name = decodeURIComponent((req.url || '').split('?')[0]); } catch { next(); return; }
  if (!name.startsWith('/assets/')) { next(); return; }
  const file = resolve(assetRoot, name.slice(8));
  if (!file.startsWith(assetRoot + '/') || !existsSync(file) || !statSync(file).isFile()) { next(); return; }
  const mimes: Record<string, string> = {'.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.ogg':'audio/ogg','.wav':'audio/wav'};
  res.setHeader('Content-Type', mimes[extname(file)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-cache'); createReadStream(file).pipe(res);
 };
 return { name:'ashen-canonical-assets', configureServer(server){server.middlewares.use(serve);}, configurePreviewServer(server){server.middlewares.use(serve);} };
}
export default defineConfig({ plugins:[react(),projectAssets()], base:'./', publicDir:false,
 build:{outDir:'build',assetsDir:'app',sourcemap:false,chunkSizeWarningLimit:2000,rollupOptions:{input:{game:'index.html',motion:'animation-preview.html'}}},
 server:{host:'127.0.0.1',port:5173}, preview:{host:'127.0.0.1',port:4173}
});
