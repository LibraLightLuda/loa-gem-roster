import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { localDatabase } from './local-database.mjs';
import worker from './worker.mjs';

const env = { DB: localDatabase() };
const mime = { html: 'text/html; charset=utf-8', css: 'text/css', mjs: 'text/javascript', webp: 'image/webp', png: 'image/png', woff2: 'font/woff2' };
const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
  if (['/api/roster', '/api/visits', '/api/gem-prices'].includes(url.pathname)) {
    const body = request.method === 'POST' ? { body: Readable.toWeb(request), duplex: 'half' } : {};
    const input = new Request(url, { method: request.method, headers: request.headers, ...body });
    const result = await worker.fetch(input, env);
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
    return;
  }
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  try {
    if (!/^\/(?:assets\/(?:loa\/)?)?[a-z0-9][a-z0-9.-]*$/.test(path)) throw new Error('Invalid asset');
    const file = await readFile(new URL(`../site${path}`, import.meta.url));
    response.writeHead(200, { 'Content-Type': mime[path.split('.').pop()] ?? 'application/octet-stream' });
    response.end(file);
  } catch {
    response.writeHead(404).end();
  }
});
const port = Number(process.env.PORT ?? 4188);
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}`));
