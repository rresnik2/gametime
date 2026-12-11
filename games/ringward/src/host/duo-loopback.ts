/**
 * A test transport for online duo: host and partner in two tabs or frames of the same browser,
 * talking over a `BroadcastChannel` with artificial lag, so the netcode can be tried at a given
 * round trip without Supabase or two accounts. Dev only: `?duolab=<room>&lag=75&jitter=10`
 * (lag and jitter in ms each way). `duo-lab.html` puts both players side by side.
 */
import type { Partner } from './duo-host.ts';
import type { DuoChannel, DuoTransport } from './duo-link.ts';
import type { DuoHostBackend } from './duo-supabase.ts';
import type { PartnerBackend } from './partner.ts';

export const LAB_STREAM = 'lab';
const LAB_PARTNER: Partner = { id: 'lab-partner', username: 'lab partner' };

export interface LabOptions {
  room: string;
  lagMs: number;
  jitterMs: number;
}

export function labOptions(params: URLSearchParams): LabOptions | null {
  const room = params.get('duolab');
  if (room === null) return null;
  const num = (key: string, fallback: number): number => {
    const v = Number(params.get(key));
    return Number.isFinite(v) && params.has(key) ? Math.max(0, Math.min(2000, v)) : fallback;
  };
  return { room: room || 'default', lagMs: num('lag', 75), jitterMs: num('jitter', 0) };
}

function loopbackTransport(o: LabOptions): DuoTransport {
  return {
    joinDuo(streamId, onStatus, onMessage): DuoChannel {
      const bc = new BroadcastChannel(`ringward-duo-lab:${o.room}:${streamId}`);
      let left = false;
      // Messages keep their order, as on a WebSocket: jitter delays, but never reorders.
      let lastDue = 0;
      bc.onmessage = (e) => {
        if (!left) onMessage(e.data);
      };
      const joined = setTimeout(() => !left && onStatus('joined'), o.lagMs * 2);
      return {
        send(msg) {
          if (left) return;
          const due = Math.max(lastDue, performance.now() + o.lagMs + Math.random() * o.jitterMs);
          lastDue = due;
          setTimeout(() => !left && bc.postMessage(msg), due - performance.now());
        },
        leave() {
          left = true;
          clearTimeout(joined);
          bc.close();
        },
      };
    },
  };
}

export function labHostBackend(o: LabOptions): DuoHostBackend {
  return {
    ...loopbackTransport(o),
    createInvite: async () => 'lab',
    removePartner: async () => {},
    readPartner: async () => LAB_PARTNER,
  };
}

export function labPartnerBackend(o: LabOptions): PartnerBackend {
  return {
    ...loopbackTransport(o),
    currentUser: async () => ({ id: LAB_PARTNER.id, email: null }),
    signIn: async () => ({ id: LAB_PARTNER.id, email: null }),
    signOut: async () => {},
    claim: async () => {},
  };
}
