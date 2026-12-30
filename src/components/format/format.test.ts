import { describe, expect, it } from 'vitest';
import { formatBRL } from '@/server/domain/money';
import { formatDateBR } from '@/server/domain/dates';
import { Money } from './money';

describe('formatters', () => {
  it('formata moeda BRL com 2 casas decimais', () => {
    expect(formatBRL(123456).replace(/\u00a0/g, ' ')).toBe('R$ 1.234,56');
    expect(formatBRL(0).replace(/\u00a0/g, ' ')).toBe('R$ 0,00');
  });

  it('formata data BR DD/MM/AAAA', () => {
    expect(formatDateBR('2026-10-05')).toBe('05/10/2026');
  });

  it('Money com tone="performance" (padrão): negativo fica negativo', () => {
    const el = Money({ cents: -100, colored: true });
    expect(el.props.className).toContain('text-negative');
  });

  it('Money com tone="flow": negativo não fica negativo (na cor do texto) e positivo fica positivo', () => {
    const neg = Money({ cents: -100, colored: true, tone: 'flow' });
    expect(neg.props.className).not.toContain('text-negative');
    expect(neg.props.className).not.toContain('text-positive');

    const pos = Money({ cents: 100, colored: true, tone: 'flow' });
    expect(pos.props.className).toContain('text-positive');

    const zero = Money({ cents: 0, colored: true, tone: 'flow' });
    expect(zero.props.className).toContain('text-muted-foreground');
  });
});
