import { parseMobileAmount } from './mobile-entry-sheet.component';

describe('Mobile amount input', () => {
  it('accepts zero and a single decimal separator with either keyboard layout', () => {
    expect(parseMobileAmount(' 12,50 ')).toBe(12.5);
    expect(parseMobileAmount('12.50')).toBe(12.5);
    expect(parseMobileAmount(',5')).toBe(0.5);
    expect(parseMobileAmount('0')).toBe(0);
  });

  it('rejects empty input, signs, grouping separators, expressions, and non-finite amounts', () => {
    for (const value of ['', ' ', '-3', '+2', '1.234,56', '1,234.56', '1,2,3', '1 234', '3+2', '1e4', '9'.repeat(400)]) {
      expect(parseMobileAmount(value)).withContext(value).toBeNull();
    }
  });
});
