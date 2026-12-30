import { describe, expect, it } from 'vitest';
import type { MonthlySeriesResult } from '@/server/queries/monthly';
import { monthlyChartData } from './monthly-data';

describe('monthlyChartData', () => {
  it('junta as formas de pagamento cinza numa série só, sem perder centavos', () => {
    const result: MonthlySeriesResult = Object.assign(
      [{ month: '2026-12-01', values: { pix: 1000, cash: 200, ted_doc: 30, outros: 4 } }],
      {
        labels: {
          pix: { label: 'Pix', color: null },
          cash: { label: 'Dinheiro', color: null },
          ted_doc: { label: 'TED/DOC', color: null },
          outros: { label: 'Outros', color: null },
        },
      }
    );

    const { points, series } = monthlyChartData(result, 'paymentMethod');

    expect(series.map((s) => s.label)).toEqual(['Pix', 'Outras formas']);
    expect(series.map((s) => points[0]!.values[s.key])).toEqual([1000, 234]);
  });
});
