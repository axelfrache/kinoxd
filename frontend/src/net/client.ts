import type { ClientMsg, GameMsg, MapRef, Mode, PlayerInfo, ServerMsg } from './protocol';

export type LobbyStatus = 'idle' | 'connecting' | 'lobby' | 'started' | 'error';
export interface LobbyState {
  status: LobbyStatus; code: string; you: number; host: number; mode: Mode; map: MapRef | null; players: PlayerInfo[]; error: string;
}

const ERRORS: Record<string, string> = {
  not_found: 'No room with that code', full: 'This room is full (4 players)', started: 'This game has already started',
  not_host: 'Only the host can start', bad_request: 'Invalid request', connection: 'Cannot reach the game server',
  map_unknown: 'This server does not offer that map', map_forbidden: 'This server does not allow custom maps',
};

/** Same origin `/ws` (served by the Node server in production, proxied by Vite in development) unless VITE_WS_URL is set. */
export function serverUrl() {
  const env = import.meta.env.VITE_WS_URL as string | undefined;
  if (env) return env;
  return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
}

/** WebSocket connection to the lobby / relay server. */
export class NetClient {
  state: LobbyState = { status: 'idle', code: '', you: 0, host: 0, mode: 'classic', map: null, players: [], error: '' };
  onChange?: (s: LobbyState) => void;
  onStarted?: (mode: Mode, map: MapRef) => void;
  onMessage?: (from: number, d: GameMsg) => void;
  onClosed?: (reason: string) => void;
  /** Membership changes (someone joined or left), also during the game. */
  onPlayers?: (players: PlayerInfo[]) => void;
  private ws: WebSocket | null = null;

  get isHost() { return this.state.you !== 0 && this.state.you === this.state.host; }

  private set(patch: Partial<LobbyState>) { this.state = { ...this.state, ...patch }; this.onChange?.(this.state); }

  private connect(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve(this.ws);
    this.set({ status: 'connecting', error: '' });
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(serverUrl());
      ws.onopen = () => { this.ws = ws; resolve(ws); };
      ws.onerror = () => { this.set({ status: 'error', error: ERRORS.connection }); reject(new Error('connection')); };
      ws.onmessage = e => { try { this.receive(JSON.parse(e.data as string) as ServerMsg); } catch { /* ignore malformed frames */ } };
      ws.onclose = () => {
        if (this.ws !== ws) return;
        this.ws = null;
        const was = this.state.status;
        if (was === 'started') this.onClosed?.('connection');
        else if (was === 'lobby') this.set({ status: 'error', error: ERRORS.connection });
      };
    });
  }

  private receive(m: ServerMsg) {
    switch (m.t) {
      case 'joined': this.set({ status: 'lobby', code: m.code, you: m.you, host: m.host, mode: m.mode, map: m.map, players: m.players, error: '' }); break;
      case 'players': this.set({ host: m.host, players: m.players }); this.onPlayers?.(m.players); break;
      case 'started': this.set({ status: 'started', mode: m.mode, map: m.map }); this.onStarted?.(m.mode, m.map); break;
      case 'msg': this.onMessage?.(m.from, m.d); break;
      case 'error': this.set({ status: this.state.status === 'connecting' ? 'error' : this.state.status, error: ERRORS[m.reason] ?? m.reason }); break;
      case 'closed': this.onClosed?.(m.reason); break;
    }
  }

  private raw(m: ClientMsg) { if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }

  async create(name: string, mode: Mode, map?: MapRef) { await this.connect(); this.raw({ t: 'create', name, mode, map }); }
  async join(code: string, name: string) { await this.connect(); this.raw({ t: 'join', code, name }); }
  start() { this.raw({ t: 'start' }); }
  send(to: 'all' | 'host' | number, d: GameMsg) { this.raw({ t: 'send', to, d }); }
  leave() {
    this.raw({ t: 'leave' });
    const ws = this.ws; this.ws = null; ws?.close();
    this.set({ status: 'idle', code: '', you: 0, host: 0, map: null, players: [], error: '' });
  }
}
