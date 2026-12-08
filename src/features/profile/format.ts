/** Pure formatting for profiles (P2-APP-06), kept apart so it can be tested without Supabase. */

/** "1,204 followers", "1 follower". */
export function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : plural}`;
}

/** "1 h 12 m", "48 m", "under 1 m"; null while the stream hasn't started. */
export function streamLength(startedAt: string | null, endedAt: string | null, now: Date): string | null {
  if (!startedAt) return null;
  const end = endedAt ? new Date(endedAt) : now;
  const minutes = Math.floor((end.getTime() - new Date(startedAt).getTime()) / 60000);
  if (minutes < 1) return 'under 1 m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} m` : `${m} m`;
}

/** "today", "yesterday", "Nov 13", or "Nov 13, 2025" for another year (the viewer's local date). */
export function streamDay(at: string, now: Date): string {
  const date = new Date(at);
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((day(now) - day(date)) / 86_400_000);
  if (diffDays === 0) return 'today';
  if (diffDays === 1) return 'yesterday';
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
