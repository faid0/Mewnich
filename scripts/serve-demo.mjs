import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';

const file = new URL('../tests/fixtures/news.html', import.meta.url);
const server = createServer(async (_request, response) => {
  try {
    const html = await readFile(file);
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(html);
  } catch (error) {
    console.error(error);
    response.writeHead(500);
    response.end('Could not load the demo page.');
  }
});
server.listen(4173, '127.0.0.1', () => {
  console.log('Mewnich demo: http://127.0.0.1:4173');
});
