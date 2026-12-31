/** One chat message with its author, as the overlay and panel show it (P3-APP-05). */
export type ChatMessage = {
  id: number;
  stream_id: string;
  user_id: string;
  username: string;
  avatar_url: string;
  text: string;
  created_at: string;
};

/** `chat_messages.text` is 1–300 characters (`char_length`, so code points, not UTF-16 units). */
export const CHAT_MAX_CHARS = 300;
/** Messages loaded when a stream's chat opens. */
export const CHAT_HISTORY = 50;
/** Messages kept in memory per stream; older ones drop off the top of the panel. */
export const CHAT_KEEP = 200;
/** The collapsed overlay shows at most this many recent messages… */
export const OVERLAY_MAX = 4;
/** …each for this long after it arrives, then fades (wireframe W1: "each fades after ~6 s"). */
export const OVERLAY_SHOW_MS = 6_000;

/** Characters as Postgres's `char_length` counts them (an emoji is one, not two). */
export function charCount(text: string): number {
  return [...text].length;
}

export type DraftProblem = 'empty' | 'too-long';

/** Why a draft can't be sent, or null when it can. Leading and trailing spaces don't count. */
export function draftProblem(text: string): DraftProblem | null {
  const trimmed = text.trim();
  if (!trimmed) return 'empty';
  if (charCount(trimmed) > CHAT_MAX_CHARS) return 'too-long';
  return null;
}

function compare(a: ChatMessage, b: ChatMessage): number {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return a.id - b.id;
}

/**
 * Adds messages to a stream's list, oldest first. A message already there (history and Realtime
 * can both deliver it, and so can the reply to a send) is kept once. Keeps the newest CHAT_KEEP.
 */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return current;
  const byId = new Map<number, ChatMessage>();
  for (const m of current) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const merged = [...byId.values()].sort(compare);
  return merged.length > CHAT_KEEP ? merged.slice(merged.length - CHAT_KEEP) : merged;
}

/** How many messages are newer than `seen` (the newest one the viewer had scrolled to). */
export function countNewer(messages: ChatMessage[], seen: ChatMessage): number {
  return messages.filter((m) => compare(m, seen) > 0).length;
}

export function removeMessage(current: ChatMessage[], id: number): ChatMessage[] {
  return current.some((m) => m.id === id) ? current.filter((m) => m.id !== id) : current;
}

/**
 * `current` without the messages that were deleted while Realtime was down: the ones `history` (a
 * read of the newest CHAT_HISTORY) would hold and doesn't. `isNewer` says which messages came after
 * the read was sent, so it can't know them.
 */
export function withoutDeleted(
  current: ChatMessage[],
  history: ChatMessage[],
  isNewer: (message: ChatMessage) => boolean,
): ChatMessage[] {
  const known = new Set(history.map((m) => m.id));
  const beforeHistory = (m: ChatMessage) => history.length >= CHAT_HISTORY && compare(m, history[0]) < 0;
  return current.filter((m) => known.has(m.id) || isNewer(m) || beforeHistory(m));
}

/** Hides messages from people the viewer has blocked (P3-APP-11's blocks). */
export function withoutBlocked(messages: ChatMessage[], blockedIds: ReadonlySet<string>): ChatMessage[] {
  if (!blockedIds.size) return messages;
  return messages.filter((m) => !blockedIds.has(m.user_id));
}

/**
 * What the collapsed overlay shows: the newest few messages that arrived in the last
 * OVERLAY_SHOW_MS. `arrivedAt` is when this device received each one (history counts as old).
 */
export function overlayMessages(
  messages: ChatMessage[],
  arrivedAt: ReadonlyMap<number, number>,
  now: number,
): ChatMessage[] {
  const recent = messages.filter((m) => {
    const at = arrivedAt.get(m.id);
    return at !== undefined && now - at < OVERLAY_SHOW_MS;
  });
  return recent.slice(-OVERLAY_MAX);
}
