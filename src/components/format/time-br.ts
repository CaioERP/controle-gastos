import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import { TZ } from '@/server/domain/dates';

/** "14:32" no fuso America/Sao_Paulo. */
export function formatTimeBR(iso: string): string {
  return format(new TZDate(new Date(iso).getTime(), TZ), 'HH:mm');
}

/**
 * "20/10/2026 14:32" (ou "14:32:05" com `seconds`) no fuso America/Sao_Paulo; "—" sem data válida.
 * O fuso é fixo para servidor e navegador escreverem o mesmo texto: se divergem, a hidratação falha.
 */
export function formatDateTimeBR(iso: string | Date | null, opts?: { seconds?: boolean }): string {
  const time = iso === null ? NaN : new Date(iso).getTime();
  if (Number.isNaN(time)) return '—';
  return format(new TZDate(time, TZ), opts?.seconds ? 'dd/MM/yyyy HH:mm:ss' : 'dd/MM/yyyy HH:mm');
}
