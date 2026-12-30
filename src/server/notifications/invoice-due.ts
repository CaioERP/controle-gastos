import { differenceInCalendarDays, parseISO } from 'date-fns';
import { and, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { accounts, invoices } from '@/server/db/schema';
import { addDaysISO, formatDateBR } from '@/server/domain/dates';
import { formatBRL } from '@/server/domain/money';
import type { Notice } from './emit';

function dueLabel(daysLeft: number): string {
  if (daysLeft === 0) return 'vence hoje';
  if (daysLeft === 1) return 'vence amanhã';
  return `vence em ${daysLeft} dias`;
}

export async function invoiceDueNotices(db: Db, today: string): Promise<Notice[]> {
  const maxDueDate = addDaysISO(today, 3);
  const dueSoonInvoices = await db
    .select({
      id: invoices.id,
      dueDate: invoices.dueDate,
      totalCents: invoices.totalCents,
      accountName: accounts.name,
    })
    .from(invoices)
    .innerJoin(accounts, eq(accounts.id, invoices.accountId))
    .where(
      and(
        inArray(invoices.status, ['open', 'closed']),
        gte(invoices.dueDate, today),
        lte(invoices.dueDate, maxDueDate),
        sql`${invoices.totalCents} > 0`,
      ),
    );

  const todayParsed = parseISO(today);
  return dueSoonInvoices.map((inv) => {
    const daysLeft = differenceInCalendarDays(parseISO(inv.dueDate), todayParsed);
    return {
      type: 'invoice_due_soon',
      title: `Fatura vencendo em breve: ${inv.accountName}`,
      message: `A fatura no valor de ${formatBRL(inv.totalCents)} ${dueLabel(daysLeft)} (${formatDateBR(inv.dueDate)}).`,
      actionUrl: '/faturas',
      entityType: 'invoice',
      entityId: inv.id,
      fingerprint: `invoice:${inv.id}:due-soon:${inv.dueDate}`,
    };
  });
}
