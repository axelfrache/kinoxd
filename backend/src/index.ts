import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'node:path';
import { Rooms, parseClientMsg, type Conn } from './rooms.js';
import { serveStatic } from './static.js';
import { loadMapCatalog, publicConfig } from './maps.js';

const PORT = Number(process.env.PORT ?? 8081);
const HEARTBEAT_MS = 15_000;
// built frontend to serve next to the WebSocket (set in the Docker image; unset in development, where Vite serves it)
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : null;

const maps = loadMapCatalog();
const rooms = new Rooms(Math.random, maps);
const json = (res: http.ServerResponse, body: unknown, status = 200) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-cache' }); res.end(JSON.stringify(body));
};
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  if (url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
  if (url === '/api/maps') return json(res, publicConfig(maps));
  if (url.startsWith('/api/maps/')) {
    const m = maps.maps.find(e => e.id === decodeURIComponent(url.slice('/api/maps/'.length)));
    return m ? json(res, m.data) : json(res, { error: 'not_found' }, 404);
  }
  if (STATIC_DIR && serveStatic(STATIC_DIR, req, res)) return;
  res.writeHead(404); res.end();
});
// 64 KB is far above the largest snapshot (300 zombies in Hell mode ≈ 15 KB)
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

let nextId = 1;
const alive = new WeakSet<WebSocket>();

wss.on('connection', ws => {
  const conn: Conn = { id: nextId++, send: msg => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); } };
  alive.add(ws);
  ws.on('pong', () => alive.add(ws));
  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    const msg = parseClientMsg(data.toString());
    if (!msg) { conn.send({ t: 'error', reason: 'bad_request' }); return; }
    rooms.handle(conn, msg);
  });
  ws.on('close', () => rooms.leave(conn));
  ws.on('error', () => ws.terminate());
});

// drop connections that stopped answering pings (closed laptop, lost network)
const beat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.has(ws)) { ws.terminate(); continue; }
    alive.delete(ws); ws.ping();
  }
}, HEARTBEAT_MS);

server.listen(PORT, () => {
  console.log(`kinoxd server listening on :${PORT}${STATIC_DIR ? ` (serving ${STATIC_DIR})` : ''}`);
  const b = maps.builtin === 'all' ? 'all' : maps.builtin.join(', ') || 'none';
  console.log(`maps: ${maps.maps.length} from MAPS_DIR${maps.maps.length ? ` (${maps.maps.map(m => m.id).join(', ')})` : ''} · built-in: ${b} · custom: ${maps.allowCustom ? 'allowed' : 'off'} · default: ${maps.default}`);
});

const shutdown = () => { clearInterval(beat); wss.close(); server.close(() => process.exit(0)); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
