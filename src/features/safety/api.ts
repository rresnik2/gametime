import { getSupabase } from '@/lib/supabase';

/** Someone who can be reported or blocked. */
export type SafetyUser = { id: string; username: string };

/** What a report is about (`reports.target_type`), and who's behind it. */
export type ReportTarget =
  | { type: 'stream'; streamId: string; user: SafetyUser }
  | { type: 'user'; user: SafetyUser }
  | { type: 'chat_message'; messageId: number; user: SafetyUser };

/** Hi-fi R1's reasons, in its order (decision 023). */
export const REPORT_REASONS = [
  'Spam or scam',
  'Harassment or hate',
  'Sexual content',
  'Violence or threats',
  'Self-harm',
  'Someone under 13',
  'Something else',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/** The optional details (R2): with the reason, inside the schema's 500-character `reports.reason`. */
export const REPORT_DETAILS_MAX = 450;

/** "Report stream", "Report @nova", "Report message" (R1's title). */
export function reportTitle(target: ReportTarget): string {
  if (target.type === 'stream') return 'Report stream';
  if (target.type === 'chat_message') return 'Report message';
  return `Report @${target.user.username}`;
}

/** `reports.reason`: the reason, then the details if there are any. */
export function reportReasonText(reason: ReportReason, details: string): string {
  const extra = details.trim().slice(0, REPORT_DETAILS_MAX);
  return extra ? `${reason}: ${extra}` : reason;
}

function targetId(target: ReportTarget): string {
  if (target.type === 'stream') return target.streamId;
  if (target.type === 'chat_message') return String(target.messageId);
  return target.user.id;
}

/** Files a report as the signed-in user (`reports`: insert-only for users, decision 023). */
export async function fileReport(target: ReportTarget, reason: ReportReason, details: string): Promise<void> {
  const { error } = await getSupabase()
    .from('reports')
    .insert({ target_type: target.type, target_id: targetId(target), reason: reportReasonText(reason, details) });
  if (error) throw new Error(error.message);
}

type BlockListener = (userId: string, blocked: boolean) => void;
const blockListeners = new Set<BlockListener>();

/**
 * Tells every screen that's showing this person (the feed, chat, a profile) that they were blocked
 * or unblocked here. Returns the unsubscribe.
 */
export function onBlockChange(listener: BlockListener): () => void {
  blockListeners.add(listener);
  return () => {
    blockListeners.delete(listener);
  };
}

function emitBlockChange(userId: string, blocked: boolean) {
  for (const listener of blockListeners) listener(userId, blocked);
}

export async function blockUser(viewerId: string, userId: string): Promise<void> {
  const { error } = await getSupabase().from('blocks').insert({ blocker_id: viewerId, blocked_id: userId });
  // 23505: already blocked (another device, a double tap), which is the state we wanted.
  if (error && error.code !== '23505') throw new Error(error.message);
  emitBlockChange(userId, true);
}

export async function unblockUser(viewerId: string, userId: string): Promise<void> {
  const { error } = await getSupabase().from('blocks').delete().eq('blocker_id', viewerId).eq('blocked_id', userId);
  if (error) throw new Error(error.message);
  emitBlockChange(userId, false);
}

type UndoListener = (userId: string) => void;
const undoListeners = new Set<UndoListener>();

/**
 * Tells screens that a block was taken straight back ("Blocked nova · Undo"), after `onBlockChange`
 * has said it's gone. A screen that hid something for the block brings it back. An unblock from
 * Settings, maybe weeks later, only counts from the next load. Returns the unsubscribe.
 */
export function onBlockUndone(listener: UndoListener): () => void {
  undoListeners.add(listener);
  return () => {
    undoListeners.delete(listener);
  };
}

export async function undoBlock(viewerId: string, userId: string): Promise<void> {
  await unblockUser(viewerId, userId);
  for (const listener of undoListeners) listener(userId);
}

export type BlockedAccount = { id: string; username: string; avatarUrl: string | null; blockedAt: string };

/** P5's list: the viewer's blocks, newest first. */
export async function fetchBlockedAccounts(viewerId: string): Promise<BlockedAccount[]> {
  const { data, error } = await getSupabase()
    .from('blocks')
    .select('blocked_id, created_at, profile:profiles!blocks_blocked_id_fkey(username, avatar_url)')
    .eq('blocker_id', viewerId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  type Row = { blocked_id: string; created_at: string; profile: { username: string; avatar_url: string | null } | null };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.profile)
    .map((r) => ({ id: r.blocked_id, username: r.profile!.username, avatarUrl: r.profile!.avatar_url, blockedAt: r.created_at }));
}
