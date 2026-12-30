import { describe, expect, it } from 'vitest';
import { formatDateTimeBR, formatTimeBR } from './time-br';

describe('formatTimeBR', () => {
  it('mostra a hora no fuso de São Paulo', () => {
    expect(formatTimeBR('2026-10-20T17:32:00.000Z')).toBe('14:32');
  });
});

describe('formatDateTimeBR', () => {
  it('usa o dia e a hora de São Paulo, e não os da máquina', () => {
    expect(formatDateTimeBR('2026-10-21T01:32:05.000Z')).toBe('20/10/2026 22:32');
    expect(formatDateTimeBR('2026-10-21T01:32:05.000Z', { seconds: true })).toBe('20/10/2026 22:32:05');
  });

  it('sem data válida mostra um traço', () => {
    expect(formatDateTimeBR(null)).toBe('—');
    expect(formatDateTimeBR('x')).toBe('—');
  });
});
