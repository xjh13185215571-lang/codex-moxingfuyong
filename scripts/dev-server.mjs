import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, isAbsolute, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.cwd();
const port = Number(process.env.PORT || 5173);

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

export function resolveStaticFile(rootDirectory, requestPathname) {
  const pathname = requestPathname === '/' ? '/index.html' : decodeURIComponent(requestPathname);
  const target = normalize(join(rootDirectory, pathname));
  const relativePath = relative(rootDirectory, target);

  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    return null;
  }

  if (!existsSync(target) || !statSync(target).isFile()) {
    return null;
  }

  return target;
}

const server = createServer((request, response) => {
  const url = new URL(request.url || '/', `http://${request.headers.host}`);
  const target = resolveStaticFile(root, url.pathname);

  if (!target) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Not found');
    return;
  }

  response.writeHead(200, {
    'content-type': contentTypes[extname(target)] || 'application/octet-stream'
  });
  createReadStream(target).pipe(response);
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  server.listen(port, '127.0.0.1', () => {
    console.log(`Engineering Memory MVP running at http://127.0.0.1:${port}`);
  });
}
