import { parseMobileAmount } from './mobile-entry-sheet.component';

describe('Mobile amount input', () => {
  it('accepts zero and a single decimal separator with either keyboard layout', () => {
    expect(parseMobileAmount(' 12,50 ')).toBe(12.5);
    expect(parseMobileAmount('12.50')).toBe(12.5);
    expect(parseMobileAmount(',5')).toBe(0.5);
    expect(parseMobileAmount('0')).toBe(0);
  });

  it('calculates addition, subtraction and space-separated amounts', () => {
    expect(parseMobileAmount('12,50 + 3 - 1')).toBe(14.5);
    expect(parseMobileAmount('12,50 3 1')).toBe(16.5);
    expect(parseMobileAmount(',5 + .25')).toBe(0.75);
    expect(parseMobileAmount('0.1 + 0.2')).toBe(0.3);
    expect(parseMobileAmount('4 - 4')).toBe(0);
  });

  it('rejects malformed, negative, and non-finite amounts', () => {
    for (const value of ['', ' ', '-3', '2 - 3', '1.234,56', '1,234.56', '1,2,3', '3+', '2*3', '1e4', '9'.repeat(400)]) {
      expect(parseMobileAmount(value)).withContext(value).toBeNull();
    }
  });
});
