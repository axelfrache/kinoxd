import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'node:path';
import { Rooms, parseClientMsg, type Conn } from './rooms.js';
import { serveStatic } from './static.js';

const PORT = Number(process.env.PORT ?? 8081);
const HEARTBEAT_MS = 15_000;
// built frontend to serve next to the WebSocket (set in the Docker image; unset in development, where Vite serves it)
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : null;

const rooms = new Rooms();
const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); return; }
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

server.listen(PORT, () => console.log(`kinoxd server listening on :${PORT}${STATIC_DIR ? ` (serving ${STATIC_DIR})` : ''}`));

const shutdown = () => { clearInterval(beat); wss.close(); server.close(() => process.exit(0)); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
