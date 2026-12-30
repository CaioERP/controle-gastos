import { formatMonthBR } from '@/server/domain/dates';
import type { MonthlySeriesResult } from '@/server/queries/monthly';
import type { MonthlyPoint, MonthlySeries } from './monthly-chart';
import { NEUTRAL_COLOR, paymentMethodColor, seriesColor } from './palette';

/** As formas de pagamento são tons de uma cor só: nas linhas, o traço separa os tons vizinhos. */
const PAYMENT_METHOD_DASH: Record<string, string> = { debit_card: '6 3', pix: '2 3', boleto: '8 3 2 3' };

/**
 * Converte o retorno de getMonthlySeries (array com `labels` anexado, que não sobrevive à
 * serialização para o cliente) em props simples para <MonthlyChart/>.
 */
export function monthlyChartData(
  result: MonthlySeriesResult,
  colorMode: 'db' | 'paymentMethod' = 'db'
): { points: MonthlyPoint[]; series: MonthlySeries[] } {
  const series: MonthlySeries[] = Object.entries(result.labels).map(([key, { label, color }], i) => ({
    key,
    label,
    color:
      key === 'outros'
        ? NEUTRAL_COLOR
        : colorMode === 'paymentMethod'
          ? paymentMethodColor(key)
          : seriesColor(color, i),
    dash: colorMode === 'paymentMethod' ? PAYMENT_METHOD_DASH[key] : undefined,
  }));
  const points: MonthlyPoint[] = result.map((p) => ({ label: formatMonthBR(p.month), values: p.values }));
  return colorMode === 'paymentMethod' ? groupNeutral(points, series) : { points, series };
}

/** Várias séries cinza seriam indistinguíveis no gráfico: viram uma só, com a soma delas. */
function groupNeutral(points: MonthlyPoint[], series: MonthlySeries[]) {
  const neutral = series.filter((s) => s.color === NEUTRAL_COLOR);
  if (neutral.length < 2) return { points, series };
  return {
    series: [
      ...series.filter((s) => s.color !== NEUTRAL_COLOR),
      { key: 'outros', label: 'Outras formas', color: NEUTRAL_COLOR },
    ],
    points: points.map((p) => ({
      ...p,
      values: { ...p.values, outros: neutral.reduce((sum, s) => sum + (p.values[s.key] ?? 0), 0) },
    })),
  };
}
