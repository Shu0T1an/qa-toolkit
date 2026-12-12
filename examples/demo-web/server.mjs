import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const tauriApiRoot = path.join(repoRoot, 'node_modules', '@tauri-apps', 'api');

const host = process.env.DEMO_HOST ?? '127.0.0.1';
const port = Number(process.env.DEMO_PORT ?? 4173);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

async function resolveFile(urlPath) {
  const vendorPrefix = '/vendor/@tauri-apps/api/';
  if (urlPath.startsWith(vendorPrefix)) {
    const relative = urlPath.slice(vendorPrefix.length);
    const candidate = path.resolve(tauriApiRoot, relative);
    if (!candidate.startsWith(tauriApiRoot + path.sep)) return null;
    return candidate;
  }

  const relative = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const candidate = path.resolve(here, relative);
  if (!candidate.startsWith(here + path.sep)) return null;
  return candidate;
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', `http://${host}:${port}`);
    const filePath = await resolveFile(decodeURIComponent(url.pathname));
    if (!filePath) {
      response.writeHead(403, { 'content-type': 'text/plain' }).end('forbidden');
      return;
    }

    const info = await stat(filePath).catch(() => null);
    if (!info || !info.isFile()) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
      return;
    }

    const body = await readFile(filePath);
    response.writeHead(200, {
      'content-type': mimeTypes[path.extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    response.end(body);
  } catch (cause) {
    response.writeHead(500, { 'content-type': 'text/plain' }).end(String(cause));
  }
});

server.listen(port, host, () => {
  console.log(`demo-web listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
