import { and, eq, gt, gte, inArray, isNotNull, isNull, lt, ne } from 'drizzle-orm';
import type { Db } from '@/server/db/client';
import { accounts, invoices, transactions } from '@/server/db/schema';
import { addDaysISO, addMonthsISO, monthEnd, today as getToday } from '@/server/domain/dates';
import type { TxKind } from '@/server/domain/enums';
import { txLive } from '@/server/ledger';

/** `nextClosing` é o fechamento da fatura seguinte: o pagamento é procurado até ele. */
export type UnpaidInvoice = {
  id: string;
  accountId: string;
  closingDate: string;
  nextClosing: string;
  dueDate: string;
  totalCents: number;
};
/** Dinheiro que saiu ou chegou para pagar fatura. Valor positivo. */
export type Payment = { date: string; amountCents: number };
/** Lançamento na própria conta do cartão, com o sinal do banco (R1). */
export type CardMovement = {
  accountId: string;
  invoiceId: string | null;
  date: string;
  amountCents: number;
  kind: TxKind;
};
export type Settlement = { paidAt: string; paidAmountCents: number };

/** A saída da conta e o "Pagamento recebido" do cartão podem diferir em alguns dias. */
const CLEARING_DAYS = 3;

const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
/** 1%, a mesma tolerância de `matchUnpaidInvoiceForPayment`. */
const isClose = (expected: number, actual: number) => Math.abs(expected - actual) <= expected * 0.01;

/** Fechamento seguinte: o da próxima fatura do cartão ou, sem ela, um mês depois. */
export function nextClosingOf(closingDate: string, cardClosings: string[]): string {
  const next = cardClosings.filter((d) => d > closingDate).sort()[0];
  if (next && next <= addDaysISO(closingDate, 45)) return next;
  const nextMonth = addMonthsISO(closingDate, 1);
  return closingDate === monthEnd(closingDate) ? monthEnd(nextMonth) : nextMonth;
}

/**
 * Estornos que abatem o valor a pagar. Ficam de fora o que já está somado na própria fatura e o que
 * anula um débito igual feito depois do fechamento: compra nova cancelada, ou o par
 * "saldo em atraso" / "crédito de atraso" que o banco lança quando a fatura NÃO foi paga.
 */
function refundsFor(invoice: UnpaidInvoice, movements: CardMovement[]): CardMovement[] {
  const debits = movements.filter((m) => m.kind === 'expense' && m.amountCents < 0);
  return movements.filter((m) => {
    if (m.kind !== 'refund' || m.amountCents <= 0 || m.invoiceId === invoice.id) return false;
    const pair = debits.findIndex((d) => d.date <= m.date && d.amountCents === -m.amountCents);
    if (pair === -1) return true;
    debits.splice(pair, 1);
    return false;
  });
}

/**
 * Casa faturas fechadas sem pagamento com o que as quitou. O recebimento no próprio cartão vem
 * primeiro, porque diz com certeza qual cartão foi pago; a saída da conta corrente só entra no que
 * sobrou, para a fatura de vencimento mais próximo. Cada saída quita uma fatura só.
 */
export function matchSettlements(
  unpaid: UnpaidInvoice[],
  alreadyPaid: Payment[],
  bankPayments: Payment[],
  cardMovements: CardMovement[],
): Map<string, Settlement> {
  const settled = new Map<string, Settlement>();
  const available = [...bankPayments];
  const consume = (p: Payment) => {
    const [best] = available
      .filter((a) => isClose(p.amountCents, a.amountCents) && daysBetween(a.date, p.date) <= CLEARING_DAYS)
      .sort((a, b) => daysBetween(a.date, p.date) - daysBetween(b.date, p.date));
    if (best) available.splice(available.indexOf(best), 1);
  };
  alreadyPaid.forEach(consume);

  const pending = unpaid
    .filter((i) => i.totalCents > 0)
    .map((invoice) => {
      const movements = cardMovements
        .filter(
          (m) => m.accountId === invoice.accountId && m.date > invoice.closingDate && m.date <= invoice.nextClosing,
        )
        .sort(byDate);
      const refunds = refundsFor(invoice, movements);
      const refundedUntil = (date: string) =>
        refunds.filter((r) => r.date <= date).reduce((sum, r) => sum + r.amountCents, 0);
      return { invoice, movements, refundedUntil };
    });

  for (const { invoice, movements, refundedUntil } of pending) {
    const parts: Payment[] = [];
    let received = 0;
    for (const m of movements) {
      if (m.kind !== 'invoice_payment' || m.amountCents <= 0) continue;
      parts.push(m);
      received += m.amountCents;
      if (received + refundedUntil(m.date) >= invoice.totalCents * 0.99) {
        settled.set(invoice.id, { paidAt: m.date, paidAmountCents: received });
        parts.forEach(consume);
        break;
      }
    }
  }

  const candidates = pending
    .filter(({ invoice }) => !settled.has(invoice.id))
    .flatMap(({ invoice, refundedUntil }) =>
      available
        .filter(
          (p) =>
            p.date > invoice.closingDate &&
            p.date <= invoice.nextClosing &&
            (isClose(invoice.totalCents, p.amountCents) ||
              isClose(invoice.totalCents, p.amountCents + refundedUntil(p.date))),
        )
        .map((payment) => ({ invoice, payment, distance: daysBetween(payment.date, invoice.dueDate) })),
    )
    .sort((a, b) => a.distance - b.distance);
  const used = new Set<Payment>();
  for (const { invoice, payment } of candidates) {
    if (settled.has(invoice.id) || used.has(payment)) continue;
    used.add(payment);
    settled.set(invoice.id, { paidAt: payment.date, paidAmountCents: payment.amountCents });
  }
  return settled;
}

/**
 * Quita as faturas fechadas que já têm pagamento registrado (R6). `classifyKinds` só olha os
 * lançamentos que acabaram de mudar e até 5 dias do vencimento; aqui entram o pagamento atrasado,
 * o que chegou antes da fatura e o que só aparece no cartão. Idempotente.
 */
export async function settleInvoices(db: Db, todayStr = getToday()): Promise<number> {
  const unpaid = await db
    .select({
      id: invoices.id,
      accountId: invoices.accountId,
      closingDate: invoices.closingDate,
      dueDate: invoices.dueDate,
      totalCents: invoices.totalCents,
    })
    .from(invoices)
    .where(and(isNull(invoices.paidAt), gt(invoices.totalCents, 0), lt(invoices.closingDate, todayStr)));
  if (unpaid.length === 0) return 0;

  const since = unpaid.reduce((min, i) => (i.closingDate < min ? i.closingDate : min), unpaid[0]!.closingDate);
  const cardIds = [...new Set(unpaid.map((i) => i.accountId))];

  const closings = await db
    .select({ accountId: invoices.accountId, closingDate: invoices.closingDate })
    .from(invoices)
    .where(inArray(invoices.accountId, cardIds));
  const paid = await db
    .select({ date: invoices.paidAt, amountCents: invoices.paidAmountCents })
    .from(invoices)
    .where(and(isNotNull(invoices.paidAt), gte(invoices.paidAt, addDaysISO(since, -CLEARING_DAYS))));
  const bankRows = await db
    .select({ date: transactions.date, amountCents: transactions.amountCents })
    .from(transactions)
    .innerJoin(accounts, eq(accounts.id, transactions.accountId))
    .where(
      and(
        txLive,
        ne(transactions.status, 'projected'),
        gte(transactions.date, since),
        ne(accounts.type, 'credit_card'),
        eq(transactions.kind, 'invoice_payment'),
        lt(transactions.amountCents, 0),
      ),
    );
  // Só lançados: um recebimento pendente que sumisse deixaria a fatura paga sem ninguém para desfazer
  const cardRows = await db
    .select({
      accountId: transactions.accountId,
      invoiceId: transactions.invoiceId,
      date: transactions.date,
      amountCents: transactions.amountCents,
      kind: transactions.kind,
    })
    .from(transactions)
    .where(
      and(
        txLive,
        eq(transactions.status, 'posted'),
        gte(transactions.date, since),
        inArray(transactions.accountId, cardIds),
      ),
    );

  const settled = matchSettlements(
    unpaid.map((i) => ({
      ...i,
      nextClosing: nextClosingOf(
        i.closingDate,
        closings.filter((c) => c.accountId === i.accountId).map((c) => c.closingDate),
      ),
    })),
    paid.flatMap((p) => (p.date && p.amountCents ? [{ date: p.date, amountCents: p.amountCents }] : [])),
    bankRows.map((r) => ({ date: r.date, amountCents: -r.amountCents })),
    cardRows,
  );
  for (const [id, settlement] of settled) {
    await db
      .update(invoices)
      .set({ ...settlement, status: 'paid', updatedAt: new Date() })
      .where(eq(invoices.id, id));
  }
  return settled.size;
}
