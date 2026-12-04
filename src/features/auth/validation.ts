/**
 * Sign-up and log-in field rules. They mirror the database (schema v1): usernames match
 * `^[a-z0-9_]{3,20}$`, and `account_details` rejects anyone under 13 (decision 005).
 */

export const MIN_PASSWORD_LENGTH = 8;
export const MINIMUM_AGE = 13;
/** Going live is 16+ (decision 005). The database's `can_stream()` has the final say. */
export const STREAMING_AGE = 16;

const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
// Deliberately loose: Supabase Auth has the final say on email addresses.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Usernames are stored in lower case, so normalise what the user types. */
export function normalizeUsername(input: string): string {
  return input.trim().replace(/^@/, '').toLowerCase();
}

export function usernameError(username: string): string | null {
  if (!username) return 'Choose a username.';
  if (username.length < 3) return 'At least 3 characters.';
  if (username.length > 20) return 'At most 20 characters.';
  if (!USERNAME_RE.test(username)) return 'Only letters, numbers and _.';
  return null;
}

export function emailError(email: string): string | null {
  if (!email.trim()) return 'Enter your email.';
  if (!EMAIL_RE.test(email.trim())) return 'Enter a valid email address.';
  return null;
}

export function passwordError(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `At least ${MIN_PASSWORD_LENGTH} characters.`;
  return null;
}

export type BirthDateFields = { month: string; day: string; year: string };

/** A calendar date as `YYYY-MM-DD`, or null if the fields don't make a real date. */
export function parseBirthDate({ month, day, year }: BirthDateFields): string | null {
  if (!/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day) || !/^\d{4}$/.test(year)) return null;
  const m = Number(month);
  const d = Number(day);
  const y = Number(year);
  if (m < 1 || m > 12 || d < 1 || y < 1900) return null;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > daysInMonth) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Whole years between a `YYYY-MM-DD` birth date and `today`'s UTC calendar date. UTC, because the
 * database's age checks use `current_date`, which is UTC on Supabase: comparing on the device's
 * local date would let a birthday pass here and then fail in the database.
 */
export function ageOn(birthDate: string, today: Date): number {
  const [y, m, d] = birthDate.split('-').map(Number);
  const month = today.getUTCMonth() + 1;
  let age = today.getUTCFullYear() - y;
  const beforeBirthday = month < m || (month === m && today.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

/** `today`'s UTC calendar date as `YYYY-MM-DD` (the database's `current_date`). */
export function utcIsoDate(today: Date): string {
  return today.toISOString().slice(0, 10);
}

/**
 * The `YYYY-MM-DD` day a birth date reaches `age`. Feb 29 gives Feb 29 even in a common year; as a
 * string it still sorts between Feb 28 and Mar 1, matching `ageOn`.
 */
export function dateTurning(birthDate: string, age: number): string {
  const [y, rest] = [Number(birthDate.slice(0, 4)), birthDate.slice(4)];
  return `${String(y + age).padStart(4, '0')}${rest}`;
}

export function birthDateError(fields: BirthDateFields, today: Date): string | null {
  if (!fields.month && !fields.day && !fields.year) return 'Enter your birth date.';
  const date = parseBirthDate(fields);
  if (!date) return 'Enter a real date (month, day, four-digit year).';
  if (ageOn(date, today) < 0) return 'That date is in the future.';
  return null;
}

export function isUnderMinimumAge(birthDate: string, today: Date): boolean {
  return ageOn(birthDate, today) < MINIMUM_AGE;
}

/** A `Date`'s local calendar date as `YYYY-MM-DD`. */
export function toIsoDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

/** A `YYYY-MM-DD` date as a local `Date` at midnight. */
export function fromIsoDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Problem with a birth date from `BirthDateInput` (null means nothing picked yet). */
export function pickedBirthDateError(birthDate: string | null, today: Date): string | null {
  if (!birthDate) return 'Enter your birth date.';
  if (ageOn(birthDate, today) < 0) return 'That date is in the future.';
  return null;
}
