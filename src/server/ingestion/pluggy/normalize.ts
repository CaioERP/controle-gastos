import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import { TZ } from '../../domain/dates';
import type { AccountType } from '../../domain/enums';
import { toCents } from '../../domain/money';
import type { AccountReserve } from '../../domain/reserves';
import { parseInstallment, stripInstallmentMarker } from '../installments';
import { extractMerchantName } from '../merchant';
import { decidePaymentMethod } from '../payment-method';
import { occurredAtFromPluggy } from '../occurred-at';
import { toDisplayCase } from '../strings';
import type { NormalizedTransaction, RawAccount } from '../types';
import type { PluggyAccount, PluggyReservedBalance, PluggyTransaction } from './api';
import { logServerWarn } from '@/server/log';

function toSaoPauloDateString(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const d = new Date(trimmed);
  return format(new TZDate(d, TZ), 'yyyy-MM-dd');
}

function extractCreditDay(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const d = new Date(trimmed);
  if (isNaN(d.getTime())) return null;
  // Datas de ciclo sem horário ou em meia-noite UTC representam o dia civil da fonte, não um instante
  const iso = /^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/.test(trimmed)
    ? trimmed.slice(0, 10)
    : toSaoPauloDateString(trimmed);
  return parseInt(iso.slice(8, 10), 10);
}

/** null = caixinha sem valor informado. */
function normalizeReserve(reserve: PluggyReservedBalance): AccountReserve | null {
  const bands = reserve.availableAmounts;
  if (!bands) return null;

  let amountCents = 0;
  for (const { amount } of bands) {
    if (amount == null) return null;
    amountCents += toCents(amount);
  }

  // Só há uma taxa a mostrar quando todas as faixas rendem o mesmo
  const rates = new Set(
    bands.map(({ remuneration }) =>
      remuneration?.indexer === 'CDI' && remuneration.postFixedIndexerPercentage != null
        ? Math.round(remuneration.postFixedIndexerPercentage * 10000)
        : null,
    ),
  );
  const [rate = null] = rates;

  return {
    externalId: reserve.identification,
    name: reserve.name?.trim() || 'Caixinha',
    amountCents,
    cdiBps: rates.size === 1 ? rate : null,
  };
}

function normalizeReserves(bankData: PluggyAccount['bankData']): AccountReserve[] | undefined {
  if (!bankData?.reservedBalances) {
    return bankData?.hasReservedBalance === false ? [] : undefined;
  }
  const reserves: AccountReserve[] = [];
  for (const item of bankData.reservedBalances) {
    const reserve = normalizeReserve(item);
    // Descartar só a incompleta faria o patrimônio cair sem motivo: mantém as já gravadas
    if (!reserve) {
      logServerWarn('ingestion', 'caixinha sem valor informado; mantidas as já gravadas');
      return undefined;
    }
    reserves.push(reserve);
  }
  return reserves;
}

/**
 * Normaliza uma conta retornada pela API da Pluggy para a estrutura única RawAccount.
 */
export function normalizePluggyAccount(
  acc: PluggyAccount,
  institutionName: string
): RawAccount {
  let type: AccountType;

  if (acc.type === 'BANK') {
    if (acc.subtype === 'SAVINGS_ACCOUNT') {
      type = 'savings';
    } else {
      type = 'checking';
    }
  } else if (acc.type === 'CREDIT') {
    type = 'credit_card';
  } else if (acc.type === 'INVESTMENT') {
    type = 'investment';
  } else {
    logServerWarn(
      'ingestion',
      `tipo de conta não reconhecido: ${acc.type}/${acc.subtype}, assumindo checking`,
    );
    type = 'checking';
  }

  const cents = toCents(acc.balance);
  // Em conta-cartão, armazene saldo negativo (dívida acumulada da fatura)
  const balanceCents = type === 'credit_card' ? -Math.abs(cents) : cents;

  const closingDay = extractCreditDay(acc.creditData?.balanceCloseDate);
  const dueDay = extractCreditDay(acc.creditData?.balanceDueDate);

  return {
    externalId: acc.id,
    institutionName,
    type,
    name: acc.name,
    balanceCents,
    currency: acc.currencyCode ?? 'BRL',
    creditLimitCents:
      acc.creditData?.creditLimit != null
        ? toCents(acc.creditData.creditLimit)
        : null,
    availableLimitCents:
      acc.creditData?.availableCreditLimit != null
        ? toCents(acc.creditData.availableCreditLimit)
        : null,
    closingDay,
    dueDay,
    reserves: normalizeReserves(acc.bankData),
    raw: acc,
  };
}

/**
 * Normaliza uma transação retornada pela API da Pluggy para a estrutura canônica NormalizedTransaction.
 */
export function normalizePluggyTransaction(
  tx: PluggyTransaction,
  account: RawAccount
): NormalizedTransaction {
  // Conversão de data para fuso horário de São Paulo (YYYY-MM-DD)
  const dateStr = toSaoPauloDateString(tx.date);

  // Sinal do valor (R1: negativo = saída, positivo = entrada/estorno)
  const centsAbs = Math.abs(toCents(tx.amount));
  let amountCents: number;
  if (tx.type === 'DEBIT') {
    amountCents = -centsAbs;
  } else if (tx.type === 'CREDIT') {
    amountCents = centsAbs;
  } else {
    // Sem type explícito
    if (account.type === 'credit_card') {
      // Em cartão de crédito compras são débitos (saídas)
      amountCents = tx.amount < 0 ? -centsAbs : -centsAbs;
    } else {
      amountCents = tx.amount < 0 ? -centsAbs : centsAbs;
    }
  }

  const descriptionRaw = tx.descriptionRaw ?? tx.description;

  // Parcelamento
  let installment: NormalizedTransaction['installment'] = null;
  // Só cartão parcela: na conta corrente, "02/07" no fim do nome é a data da compra no débito
  const parsedDesc = account.type === 'credit_card' ? parseInstallment(tx.description) : null;

  if (
    tx.creditCardMetadata?.installmentNumber &&
    tx.creditCardMetadata?.totalInstallments &&
    tx.creditCardMetadata.totalInstallments > 1
  ) {
    let purchaseDateStr: string | null = null;
    if (tx.creditCardMetadata.purchaseDate) {
      const pDate = new Date(tx.creditCardMetadata.purchaseDate);
      if (!isNaN(pDate.getTime())) {
        purchaseDateStr = toSaoPauloDateString(tx.creditCardMetadata.purchaseDate);
      }
    }

    installment = {
      number: tx.creditCardMetadata.installmentNumber,
      total: tx.creditCardMetadata.totalInstallments,
      purchaseDate: purchaseDateStr,
      totalAmountCents:
        tx.creditCardMetadata.totalAmount != null
          ? toCents(tx.creditCardMetadata.totalAmount)
          : null,
    };
  } else if (parsedDesc) {
    installment = {
      number: parsedDesc.number,
      total: parsedDesc.total,
      purchaseDate: null,
      totalAmountCents: null,
    };
  }

  // Forma de pagamento
  const paymentMethod = decidePaymentMethod({
    accountType: account.type,
    sourcePaymentMethod: tx.paymentData?.paymentMethod ?? null,
    description: tx.description,
    installmentTotal: installment?.total ?? null,
  });

  // Descrição limpa exibida na interface
  const baseText = installment
    ? stripInstallmentMarker(parsedDesc?.base ?? tx.description, installment.number, installment.total)
    : tx.description;
  const description = installment
    ? `${toDisplayCase(baseText)} ${installment.number}/${installment.total}`
    : toDisplayCase(baseText);

  // Estabelecimento comercial
  const merchantSource =
    tx.merchant?.businessName ?? tx.merchant?.name ?? null;
  const merchantName = extractMerchantName({
    sourceMerchant: merchantSource,
    description: baseText,
    paymentMethod,
  });

  // Últimos 4 dígitos do cartão
  let cardLast4: string | null = null;
  if (tx.creditCardMetadata?.cardNumber) {
    const digits = tx.creditCardMetadata.cardNumber.replace(/\D/g, '');
    cardLast4 = digits.length >= 4 ? digits.slice(-4) : digits || null;
  }

  return {
    source: 'pluggy',
    externalId: tx.id,
    accountExternalId: account.externalId,
    date: dateStr,
    occurredAt: occurredAtFromPluggy(tx.date),
    amountCents,
    currency: tx.currencyCode ?? account.currency ?? 'BRL',
    descriptionRaw,
    description,
    merchantName,
    paymentMethod,
    status: tx.status === 'PENDING' ? 'pending' : 'posted',
    cardLast4,
    invoiceExternalId: tx.creditCardMetadata?.billId ?? null,
    providerCategoryId: tx.categoryId ?? null,
    installment,
    raw: tx,
  };
}
