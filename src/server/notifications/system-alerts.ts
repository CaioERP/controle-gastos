import type { Db } from '@/server/db/client';
import { today as getToday } from '@/server/domain/dates';
import { consentExpiringNotices } from './consent-expiring';
import { emitNotices } from './emit';
import { invoiceDueNotices } from './invoice-due';
import { unusualExpenseNotices } from './unusual-expense';

/**
 * Avalia alertas gerais do sistema:
 * - fatura vencendo entre hoje e hoje + 3 dias (invoice_due_soon)
 * - consentimento expirando em 15 dias (consent_expiring)
 * - despesa recente fora do padrão (unusual_expense)
 */
export async function evaluateSystemAlerts(
  db: Db,
  opts?: { transactionIds?: string[]; today?: string },
): Promise<number> {
  const todayDate = opts?.today ?? getToday();

  const notices = [
    ...(await invoiceDueNotices(db, todayDate)),
    ...(await consentExpiringNotices(db, todayDate)),
    ...(await unusualExpenseNotices(db, todayDate, opts?.transactionIds)),
  ];

  return emitNotices(db, notices);
}
