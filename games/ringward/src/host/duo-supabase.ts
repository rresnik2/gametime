/**
 * Online duo on Supabase (P2-GAME-08): the duo channel `ringward-duo:<stream_id>` and the invite
 * functions from migration 20261209000100 (decision 020). Uses the host panel's client, so the
 * partner signs in exactly like the host. Loaded only when the Supabase settings exist.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import type { Partner } from './duo-host.ts';
import type { DuoChannel, DuoTransport } from './duo-link.ts';
import type { ChannelStatus, HostBackend } from './host.ts';
import { ClaimRefused, type PartnerBackend } from './partner.ts';

const EVENT = 'duo';

/** What the host panel's duo section needs. */
export interface DuoHostBackend extends DuoTransport {
  /** A fresh invite code; the previous one stops working. */
  createInvite(streamId: string): Promise<string>;
  /** Clears the partner and cancels any unused invite. */
  removePartner(streamId: string): Promise<void>;
  /** The session's partner, if there is one. */
  readPartner(streamId: string): Promise<Partner | null>;
}

export function supabaseTransport(client: SupabaseClient): DuoTransport {
  return {
    joinDuo(streamId, onStatus, onMessage): DuoChannel {
      const channel = client.channel(`ringward-duo:${streamId}`, {
        config: { private: true, broadcast: { self: false, ack: false } },
      });
      let left = false;
      channel.on('broadcast', { event: EVENT }, ({ payload }) => {
        if (!left) onMessage(payload);
      });
      void (async () => {
        // Private channels check the user's JWT against the Realtime policies on join.
        const { data } = await client.auth.getSession();
        await client.realtime.setAuth(data.session?.access_token ?? null);
        if (left) return;
        channel.subscribe((status, err) => {
          if (left) return;
          const map: Record<string, ChannelStatus | undefined> = {
            SUBSCRIBED: 'joined',
            CHANNEL_ERROR: 'error',
            TIMED_OUT: 'error',
            CLOSED: 'closed',
          };
          const s = map[status];
          if (s) onStatus(s, err?.message || (status === 'TIMED_OUT' ? 'Timed out joining the duo channel' : undefined));
        });
      })().catch((err: unknown) => {
        if (!left) onStatus('error', err instanceof Error ? err.message : 'Channel error');
      });
      return {
        send(msg) {
          if (!left) void channel.send({ type: 'broadcast', event: EVENT, payload: msg });
        },
        leave() {
          left = true;
          void client.removeChannel(channel);
        },
      };
    },
  };
}

export function createDuoHostBackend(client: SupabaseClient): DuoHostBackend {
  return {
    ...supabaseTransport(client),

    async createInvite(streamId) {
      const { data, error } = await client.rpc('create_ringward_invite', { p_stream_id: streamId });
      if (error) throw new Error(error.message);
      return data as string;
    },

    async removePartner(streamId) {
      const { error } = await client.rpc('remove_ringward_partner', { p_stream_id: streamId });
      if (error) throw new Error(error.message);
    },

    async readPartner(streamId) {
      const { data, error } = await client.from('game_sessions').select('partner_id').eq('stream_id', streamId).maybeSingle();
      if (error) throw new Error(error.message);
      const id = (data?.partner_id as string | null | undefined) ?? null;
      if (!id) return null;
      const profile = await client.from('profiles').select('username').eq('id', id).maybeSingle();
      return { id, username: (profile.data?.username as string | undefined) ?? 'your partner' };
    },
  };
}

/** The partner page's backend: the host panel's sign-in plus the claim and the duo channel. */
export function createPartnerBackend(host: HostBackend & { client: SupabaseClient }): PartnerBackend {
  const { client } = host;
  return {
    ...supabaseTransport(client),
    currentUser: () => host.currentUser(),
    signIn: (email, password) => host.signIn(email, password),
    signOut: () => host.signOut(),

    async claim(streamId, code) {
      const { error } = await client.rpc('claim_ringward_partner', { p_stream_id: streamId, p_code: code });
      if (!error) return;
      // The function refuses with 42501 and a message meant for the player.
      if (error.code === '42501' || error.code === '22P02') {
        throw new ClaimRefused(error.code === '22P02' ? 'This invite link is not valid' : error.message);
      }
      throw new Error(/fetch|network/i.test(error.message) ? "Can't reach GameTime. Check your connection." : error.message);
    },
  };
}
