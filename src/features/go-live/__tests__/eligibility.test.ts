import { streamEligibility } from '../eligibility';

const today = new Date(2026, 11, 3); // Dec 3, 2026

describe('streamEligibility', () => {
  it('asks signed-out visitors to sign in', () => {
    expect(streamEligibility(false, null, today)).toBe('signed-out');
  });

  it('asks accounts without a birth date for one', () => {
    expect(streamEligibility(true, null, today)).toBe('needs-birth-date');
  });

  it('keeps 13-15-year-olds out until their 16th birthday', () => {
    expect(streamEligibility(true, '2012-01-01', today)).toBe('too-young');
    expect(streamEligibility(true, '2010-12-04', today)).toBe('too-young');
    expect(streamEligibility(true, '2010-12-03', today)).toBe('eligible');
  });
});
