import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { processText } from './src/pipeline.mjs';

const PORT = Number(process.env.PORT ?? 5177);
const MAX_BODY = 2 * 1024 * 1024;

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(await readFile(new URL('./public/index.html', import.meta.url)));
    }
    if (req.method === 'POST' && req.url === '/api/parse') {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > MAX_BODY) throw Object.assign(new Error('texto grande demais'), { status: 413 });
      }
      const { text = '', useAchou = true, checkStatus = false } = JSON.parse(body || '{}');
      const result = await processText(String(text), { useAchou: Boolean(useAchou), checkStatus: Boolean(checkStatus) });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(result));
    }
    res.writeHead(404).end();
  } catch (err) {
    res.writeHead(err.status ?? 500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: err.message }));
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`spike em http://localhost:${PORT}`));
