// Local preview server: node serve.mjs  ->  http://127.0.0.1:8080
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.mp4': 'video/mp4', '.jpg': 'image/jpeg' };
export const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  const p = path.join(import.meta.dirname, path.normalize(url === '/' ? '/index.html' : url));
  try { res.setHeader('content-type', types[path.extname(p)] || 'application/octet-stream'); res.end(await readFile(p)); }
  catch { res.statusCode = 404; res.end(); }
});
server.listen(Number(process.env.PORT || 8080), '127.0.0.1');
