import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const port = Number(process.env.PORT ?? 4173);
const host = '127.0.0.1';
const mockPagePath = resolve(
  import.meta.dirname,
  '..',
  'examples',
  'mock-news.html',
);

const server = createServer(async (req, res) => {
  if (req.url !== '/' && req.url !== '/mock-news.html') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const html = await readFile(mockPagePath, 'utf8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
});

server.listen(port, host, () => {
  console.log(`Mewnich mock news page running at http://${host}:${port}`);
});
