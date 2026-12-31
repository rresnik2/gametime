import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';

import { useAuth } from '@/features/auth/session';
import { onBlockChange } from '@/features/safety/api';
import { getSupabase, isSupabaseConfigured } from '@/lib/supabase';

import { fetchAuthor, fetchBlockedIds, fetchRecentMessages, sendErrorText, sendMessage } from './api';
import { draftProblem, mergeMessages, removeMessage, withoutBlocked, withoutDeleted, type ChatMessage } from './chat-list';

export type ChatStatus = 'idle' | 'loading' | 'ready' | 'error';

export type SendResult = { ok: true } | { ok: false; reason: 'signed-out' } | { ok: false; reason: 'error'; message: string };

type InsertRow = { id: number; stream_id: string; user_id: string; text: string; created_at: string };

/**
 * One stream's chat (P3-APP-05): the recent history, then new messages over Realtime
 * (`chat_messages` is in the publication). Only while `active` (the card on screen): the channel
 * is closed when the card leaves the screen, and the history is loaded again when it comes back.
 * Messages from accounts the viewer has blocked are left out, including someone blocked while the
 * chat is open (P3-APP-11). Until the block list has loaded, live messages are held back rather
 * than shown.
 *
 * Realtime only delivers while the channel is connected, so the history (and block list) is read
 * again each time the channel (re)subscribes, and merged by id; messages deleted in the meantime go.
 */
export function useChat(streamId: string, active: boolean) {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<ChatStatus>('idle');
  const [blocked, setBlocked] = useState<ReadonlySet<string>>(() => new Set());
  const blockedRef = useRef(blocked);
  // When this device received each message, for the collapsed overlay's fade (history is old).
  const [arrivedAt] = useState(() => new Map<number, number>());
  const [reloadKey, setReloadKey] = useState(0);
  const instance = useId();
  // The stream shown now, for a send that finishes after the viewer moved to another one.
  const streamRef = useRef(streamId);
  useEffect(() => {
    streamRef.current = streamId;
  }, [streamId]);

  useEffect(() => {
    blockedRef.current = blocked;
  }, [blocked]);

  // Blocks and unblocks made while this chat is open. A block list read before one of them was
  // saved can arrive after it, so these are applied on top.
  const blockChanges = useRef(new Map<string, boolean>());
  // They belong to the account that made them, so they go when another one signs in (or this one
  // signs out). Declared before the effect that loads the new account's list.
  useEffect(() => {
    blockChanges.current.clear();
  }, [viewerId]);
  // Blocked here (a chat message, a profile): their messages go at once. Unblocked: new ones show
  // again; older ones come back with the next history load.
  useEffect(
    () =>
      onBlockChange((userId, isBlocked) => {
        blockChanges.current.set(userId, isBlocked);
        const next = new Set(blockedRef.current);
        if (isBlocked) next.add(userId);
        else next.delete(userId);
        blockedRef.current = next;
        setBlocked(next);
        if (isBlocked) setMessages((current) => withoutBlocked(current, next));
      }),
    [],
  );

  useEffect(() => {
    if (!active || !isSupabaseConfigured) return;
    let live = true;
    // Live messages that arrived before the block list did; null once it has loaded.
    let held: ChatMessage[] | null = [];
    // Deleted while a read was on its way: that read may still hold them.
    const deleted = new Set<number>();
    let latestLoad = 0;
    // Loading is the point of this effect; state updates arrive after the requests.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus('loading');
    setMessages([]);
    arrivedAt.clear();

    const add = (message: ChatMessage) => {
      if (!live) return;
      if (held) {
        held.push(message);
        return;
      }
      if (blockedRef.current.has(message.user_id) || deleted.has(message.id)) return;
      if (!arrivedAt.has(message.id)) arrivedAt.set(message.id, Date.now());
      setMessages((current) => mergeMessages(current, [message]));
    };

    const load = async () => {
      const request = ++latestLoad;
      const askedAt = Date.now();
      try {
        const [read, blockedIds] = await Promise.all([
          fetchRecentMessages(streamId),
          viewerId ? fetchBlockedIds(viewerId) : Promise.resolve(new Set<string>()),
        ]);
        if (!live) return;
        for (const [userId, isBlocked] of blockChanges.current) {
          if (isBlocked) blockedIds.add(userId);
          else blockedIds.delete(userId);
        }
        blockedRef.current = blockedIds;
        setBlocked(blockedIds);
        const history = read.filter((m) => !deleted.has(m.id));
        // Only the newest read can say what's gone: an older one also lacks messages a later one found.
        const newest = request === latestLoad;
        const isNewer = (m: ChatMessage) => (arrivedAt.get(m.id) ?? 0) >= askedAt;
        setMessages((current) =>
          withoutBlocked(mergeMessages(history, newest ? withoutDeleted(current, read, isNewer) : current), blockedIds),
        );
        setStatus('ready');
        const waiting = held ?? [];
        held = null;
        waiting.forEach(add);
      } catch (error) {
        if (!live) return;
        console.warn('Loading chat failed', error);
        // A failed reload keeps the chat that's already showing.
        if (held) setStatus('error');
      }
    };

    const supabase = getSupabase();
    // Subscribe before loading the history, so nothing sent in between is missed (duplicates are
    // merged by id).
    const channel = supabase
      .channel(`chat-${streamId}-${instance}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `stream_id=eq.${streamId}` },
        (payload) => {
          const row = payload.new as InsertRow;
          if (row.stream_id !== streamId) return;
          fetchAuthor(row.user_id)
            .then((author) => add({ ...row, ...author }))
            .catch((error) => console.warn('Loading a chat username failed', error));
        },
      )
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'chat_messages' }, (payload) => {
        // A DELETE carries only the key (`old`); a deleted message from another stream is ignored.
        const row = ((payload as { old?: { id?: number } }).old ?? payload.new) as { id?: number } | undefined;
        const id = row?.id;
        if (!live || id === undefined) return;
        deleted.add(id);
        setMessages((current) => removeMessage(current, id));
      })
      .subscribe((channelStatus: string) => {
        // The first connect too: a message sent between the first read and the join would be missed.
        if (live && channelStatus === 'SUBSCRIBED') load();
      });
    // Don't wait for Realtime to show the history: it may be slow to connect, or down.
    load();

    return () => {
      live = false;
      supabase.removeChannel(channel);
    };
  }, [active, streamId, viewerId, instance, arrivedAt, reloadKey]);

  /** Sends a message as the viewer. The text is trimmed; check `draftProblem` first. */
  const send = useCallback(
    async (draft: string): Promise<SendResult> => {
      if (!viewerId) return { ok: false, reason: 'signed-out' };
      const text = draft.trim();
      if (draftProblem(text)) return { ok: false, reason: 'error', message: 'Messages are 1 to 300 characters.' };
      try {
        const author = await fetchAuthor(viewerId);
        const saved = await sendMessage(streamId, viewerId, text, author);
        // The viewer has moved on: this message belongs to the other stream's chat.
        if (streamRef.current !== streamId) return { ok: true };
        if (!arrivedAt.has(saved.id)) arrivedAt.set(saved.id, Date.now());
        setMessages((current) => mergeMessages(current, [saved]));
        return { ok: true };
      } catch (error) {
        return { ok: false, reason: 'error', message: sendErrorText(error) };
      }
    },
    [viewerId, streamId, arrivedAt],
  );

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  // Right after a switch the state still holds the last stream's messages until the effect clears it.
  const shown = useMemo(
    () => (messages.every((m) => m.stream_id === streamId) ? messages : messages.filter((m) => m.stream_id === streamId)),
    [messages, streamId],
  );

  return useMemo(
    () => ({ messages: shown, status, arrivedAt, signedIn: !!viewerId, viewerId: viewerId ?? null, send, retry }),
    [shown, status, arrivedAt, viewerId, send, retry],
  );
}
