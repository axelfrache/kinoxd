import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type http from 'node:http';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.gltf', '.svg', '.txt']);

/** Cache policy: hashed Vite bundles forever, 3D models for a week, the rest (index.html) revalidated. */
export function cacheControl(urlPath: string) {
  if (urlPath.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (urlPath.startsWith('/uploads/')) return 'public, max-age=604800';
  return 'no-cache';
}

/**
 * Resolve a request path to a file inside `root`, or null if it escapes it or does not exist.
 * Unknown paths without an extension fall back to index.html (single-page app).
 */
export function resolveFile(root: string, rawUrl: string): string | null {
  let urlPath: string;
  try { urlPath = decodeURIComponent(new URL(rawUrl, 'http://x').pathname); } catch { return null; }
  const file = path.resolve(root, '.' + path.posix.normalize(urlPath));
  if (file !== root && !file.startsWith(root + path.sep)) return null;
  try {
    const st = fs.statSync(file);
    if (st.isFile()) return file;
    if (st.isDirectory()) { const idx = path.join(file, 'index.html'); if (fs.existsSync(idx)) return idx; }
  } catch { /* not found */ }
  if (!path.extname(urlPath)) { const idx = path.join(root, 'index.html'); if (fs.existsSync(idx)) return idx; }
  return null;
}

/** Serves the built frontend (GET/HEAD); returns false when the request is not for a static file. */
export function serveStatic(root: string, req: http.IncomingMessage, res: http.ServerResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const file = resolveFile(root, req.url ?? '/');
  if (!file) return false;
  const ext = path.extname(file).toLowerCase();
  const headers: http.OutgoingHttpHeaders = {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': cacheControl(new URL(req.url ?? '/', 'http://x').pathname),
    'x-content-type-options': 'nosniff',
  };
  const gzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (gzip) { headers['content-encoding'] = 'gzip'; headers.vary = 'Accept-Encoding'; }
  else headers['content-length'] = fs.statSync(file).size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return true; }
  const stream = fs.createReadStream(file);
  stream.on('error', () => res.destroy());
  if (gzip) stream.pipe(zlib.createGzip({ level: 6 })).pipe(res); else stream.pipe(res);
  return true;
}
