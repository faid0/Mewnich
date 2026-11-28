import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

export function createDemoServer() {
  return createServer(async (request, response) => {
    try {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (path === '/photo.svg') {
        response.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        response.end(
          '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="160"><rect width="300" height="160" fill="#a8c8b0"/><circle cx="150" cy="80" r="45" fill="#faf8f2"/></svg>',
        );
        return;
      }
      const fixture =
        path === '/images' ? 'images' : path === '/' ? 'news' : undefined;
      if (!fixture) {
        response.writeHead(404);
        response.end('Not found');
        return;
      }
      const html = await readFile(
        new URL(`../tests/fixtures/${fixture}.html`, import.meta.url),
      );
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
    } catch (error) {
      console.error(error);
      response.writeHead(500);
      response.end('Could not load the demo page.');
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createDemoServer().listen(4173, '127.0.0.1', () => {
    console.log(
      'Mewnich demos: http://127.0.0.1:4173 (text), http://127.0.0.1:4173/images (images)',
    );
  });
}
