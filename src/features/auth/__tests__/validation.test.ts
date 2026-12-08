import {
  ageOn,
  birthDateError,
  emailError,
  isUnderMinimumAge,
  normalizeUsername,
  parseBirthDate,
  passwordError,
  usernameError,
} from '../validation';

const today = new Date(Date.UTC(2026, 10, 29, 12)); // Nov 29, 2026, noon UTC

describe('usernames', () => {
  it('normalises case, spaces and a leading @', () => {
    expect(normalizeUsername('  @Nova_Fan ')).toBe('nova_fan');
  });

  it('matches the database rule: 3–20 of a–z, 0–9 and _', () => {
    expect(usernameError('nova_fan')).toBeNull();
    expect(usernameError('ab')).toBe('At least 3 characters.');
    expect(usernameError('a'.repeat(21))).toBe('At most 20 characters.');
    expect(usernameError('nova-fan')).toBe('Only letters, numbers and _.');
    expect(usernameError('')).toBe('Choose a username.');
  });
});

describe('email and password', () => {
  it('accepts a normal email and rejects obvious mistakes', () => {
    expect(emailError('nova@example.com')).toBeNull();
    expect(emailError('nova@example')).not.toBeNull();
    expect(emailError('')).toBe('Enter your email.');
  });

  it('needs at least 8 characters', () => {
    expect(passwordError('1234567')).toBe('At least 8 characters.');
    expect(passwordError('12345678')).toBeNull();
  });
});

describe('birth dates', () => {
  it('builds a YYYY-MM-DD date from the three fields', () => {
    expect(parseBirthDate({ month: '3', day: '7', year: '2010' })).toBe('2010-03-07');
  });

  it('rejects dates that do not exist', () => {
    expect(parseBirthDate({ month: '2', day: '30', year: '2010' })).toBeNull();
    expect(parseBirthDate({ month: '2', day: '29', year: '2011' })).toBeNull();
    expect(parseBirthDate({ month: '2', day: '29', year: '2012' })).toBe('2012-02-29');
    expect(parseBirthDate({ month: '13', day: '1', year: '2010' })).toBeNull();
    expect(parseBirthDate({ month: '1', day: '1', year: '10' })).toBeNull();
  });

  it('counts age by whole years, turning over on the birthday', () => {
    expect(ageOn('2013-11-29', today)).toBe(13);
    expect(ageOn('2013-11-30', today)).toBe(12);
    expect(ageOn('2013-12-01', today)).toBe(12);
  });

  it('turns a Feb 29 birthday over on Mar 1 in a common year', () => {
    expect(ageOn('2012-02-29', new Date(Date.UTC(2025, 1, 28, 12)))).toBe(12);
    expect(ageOn('2012-02-29', new Date(Date.UTC(2025, 2, 1, 12)))).toBe(13);
    expect(ageOn('2012-02-29', new Date(Date.UTC(2028, 1, 29, 12)))).toBe(16);
  });

  it("uses the UTC date, like the database's current_date", () => {
    // 7am on Nov 30 in UTC+10 is still Nov 29 in UTC: not 13 yet.
    expect(ageOn('2013-11-30', new Date('2026-11-30T07:00:00+10:00'))).toBe(12);
    expect(ageOn('2013-11-30', new Date('2026-11-30T00:00:00Z'))).toBe(13);
  });

  it('blocks under-13s, and 13 on the day counts', () => {
    expect(isUnderMinimumAge('2013-11-29', today)).toBe(false);
    expect(isUnderMinimumAge('2013-11-30', today)).toBe(true);
  });

  it('explains an empty, impossible or future date', () => {
    expect(birthDateError({ month: '', day: '', year: '' }, today)).toBe('Enter your birth date.');
    expect(birthDateError({ month: '2', day: '31', year: '2000' }, today)).toMatch(/real date/);
    expect(birthDateError({ month: '1', day: '1', year: '2030' }, today)).toBe('That date is in the future.');
    expect(birthDateError({ month: '1', day: '1', year: '2000' }, today)).toBeNull();
  });
});
