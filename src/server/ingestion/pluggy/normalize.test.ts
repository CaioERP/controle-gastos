import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { PAYMENT_METHODS } from '../../domain/enums';
import {
  normalizePluggyAccount,
  normalizePluggyTransaction,
} from './normalize';
import type { PluggyAccount, PluggyTransaction } from './api';

describe('pluggy normalizer', () => {
  const fixturesDir = path.resolve(__dirname, '../../../../tests/fixtures/pluggy');

  it('normaliza todas as fixtures de tests/fixtures/pluggy/ sem erro', () => {
    if (!fs.existsSync(fixturesDir)) {
      return;
    }

    const files = fs
      .readdirSync(fixturesDir)
      .filter((f) => f.endsWith('.json'));

    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = JSON.parse(
        fs.readFileSync(path.join(fixturesDir, file), 'utf8')
      );

      const rawAccount = normalizePluggyAccount(
        content.account as PluggyAccount,
        'Instituição Teste'
      );

      expect(rawAccount.externalId).toBe(content.account.id);
      expect(rawAccount.name).toBe(content.account.name);
      if (rawAccount.type === 'credit_card') {
        expect(rawAccount.balanceCents).toBeLessThanOrEqual(0);
      }

      let foundInstallment = false;

      for (const tx of content.transactions as PluggyTransaction[]) {
        const norm = normalizePluggyTransaction(tx, rawAccount);

        // (a) Nenhuma lança erro (implícito)
        expect(norm).toBeDefined();

        // (b) Todos os enums são válidos
        expect(PAYMENT_METHODS).toContain(norm.paymentMethod);

        // (c) Datas no formato YYYY-MM-DD
        expect(norm.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

        // (d) Compras em cartão têm amountCents < 0
        if (
          rawAccount.type === 'credit_card' &&
          tx.type === 'DEBIT'
        ) {
          expect(norm.amountCents).toBeLessThan(0);
        }

        if (norm.installment) {
          foundInstallment = true;
          expect(norm.installment.number).toBeGreaterThanOrEqual(1);
          expect(norm.installment.total).toBeGreaterThanOrEqual(
            norm.installment.number
          );
        }
      }

      if (rawAccount.type === 'credit_card') {
        expect(foundInstallment).toBe(true);
      }
    }
  });

  it('caso sintético: conversão de data perto da meia-noite em São Paulo (UTC-3)', () => {
    // 2026-10-01T02:30:00.000Z em UTC corresponde a 2026-09-30 23:30 em São Paulo
    const account = normalizePluggyAccount(
      {
        id: 'acc-1',
        itemId: 'item-1',
        type: 'BANK',
        subtype: 'CHECKING_ACCOUNT',
        name: 'Conta',
        balance: 100,
      },
      'Banco Teste'
    );

    const tx: PluggyTransaction = {
      id: 'tx-midnight-1',
      accountId: 'acc-1',
      date: '2026-10-01T02:30:00.000Z',
      description: 'PADARIA REAL',
      amount: 15.0,
      type: 'DEBIT',
      status: 'POSTED',
    };

    const norm = normalizePluggyTransaction(tx, account);
    expect(norm.date).toBe('2026-09-30');
  });

  it('reconhece parcelas por creditCardMetadata e formata a descrição', () => {
    const cardAccount = normalizePluggyAccount(
      {
        id: 'acc-crd',
        itemId: 'item-1',
        type: 'CREDIT',
        name: 'Cartão',
        balance: 500,
      },
      'Nubank'
    );

    const tx: PluggyTransaction = {
      id: 'tx-meta-1',
      accountId: 'acc-crd',
      date: '2026-10-15T15:00:00.000Z',
      description: 'LOJA ELETRO',
      amount: 200.0,
      type: 'DEBIT',
      status: 'POSTED',
      creditCardMetadata: {
        installmentNumber: 3,
        totalInstallments: 10,
        totalAmount: 2000.0,
        cardNumber: '1111222233334444',
        billId: 'bill-99',
      },
    };

    const norm = normalizePluggyTransaction(tx, cardAccount);
    expect(norm.installment).toEqual({
      number: 3,
      total: 10,
      purchaseDate: null,
      totalAmountCents: 200000,
    });
    expect(norm.paymentMethod).toBe('credit_card_installment');
    expect(norm.description).toBe('Loja Eletro 3/10');
    expect(norm.cardLast4).toBe('4444');
    expect(norm.invoiceExternalId).toBe('bill-99');
  });

  it('tira o número da parcela colado no nome (cartão Itaú), inclusive do estabelecimento', () => {
    const card = normalizePluggyAccount(
      { id: 'acc-crd', itemId: 'item-1', type: 'CREDIT', name: 'Cartão', balance: 500 },
      'Itaú'
    );
    const norm = normalizePluggyTransaction(
      {
        id: 'tx-colada',
        accountId: 'acc-crd',
        date: '2026-10-15T15:00:00.000Z',
        description: 'LOJAFICTI02/08',
        amount: 200.0,
        type: 'DEBIT',
        status: 'POSTED',
        creditCardMetadata: { installmentNumber: 2, totalInstallments: 8 },
      },
      card
    );
    expect(norm.description).toBe('Lojaficti 2/8');
    expect(norm.merchantName).toBe('Lojaficti');
    expect(norm.descriptionRaw).toBe('LOJAFICTI02/08');
  });

  it('data no nome de compra no débito não é parcela', () => {
    const checking = normalizePluggyAccount(
      { id: 'acc-cc', itemId: 'item-1', type: 'BANK', name: 'Conta', balance: 500 },
      'Itaú'
    );
    const norm = normalizePluggyTransaction(
      {
        id: 'tx-debito',
        accountId: 'acc-cc',
        date: '2026-07-02T15:00:00.000Z',
        description: 'PADARIA FICT 02/07',
        amount: 20.0,
        type: 'DEBIT',
        status: 'POSTED',
      },
      checking
    );
    expect(norm.installment).toBeNull();
    expect(norm.description).toBe('Padaria Fict 02/07');
    expect(norm.paymentMethod).toBe('other');
  });

  it('extrai closingDay e dueDay sem deslocar meia-noite UTC para o dia anterior', () => {
    for (const [closeDate, dueDate] of [
      ['2026-10-10T00:00:00.000Z', '2026-10-10T00:00:00.000Z'],
      ['2026-10-10', '2026-10-10'],
      ['2026-10-10T03:00:00.000Z', '2026-10-10T03:00:00.000Z'],
    ]) {
      const account = normalizePluggyAccount(
        {
          id: 'acc-cc',
          itemId: 'item-1',
          type: 'CREDIT',
          name: 'Cartão',
          balance: 100,
          creditData: {
            balanceCloseDate: closeDate,
            balanceDueDate: dueDate,
          },
        },
        'Banco Teste',
      );
      expect(account.closingDay).toBe(10);
      expect(account.dueDay).toBe(10);
    }
  });

  describe('caixinhas da conta', () => {
    const cdi = (fraction: number) => ({ indexer: 'CDI', postFixedIndexerPercentage: fraction });
    const reservesOf = (bankData: PluggyAccount['bankData']) =>
      normalizePluggyAccount(
        { id: 'acc-1', itemId: 'item-1', type: 'BANK', name: 'Conta', balance: 0, bankData },
        'Banco Teste',
      ).reserves;

    it('converte valor e rendimento de cada caixinha, somando as faixas', () => {
      expect(
        reservesOf({
          hasReservedBalance: true,
          reservedBalances: [
            {
              name: 'Viagem',
              identification: 'res-1',
              availableAmounts: [
                { amount: 1000.1, remuneration: cdi(1.199983) },
                { amount: 0.2, remuneration: cdi(1.199983) },
              ],
            },
            {
              name: null,
              identification: 'res-2',
              availableAmounts: [
                { amount: 10, remuneration: cdi(1.2) },
                { amount: 20, remuneration: cdi(1) },
              ],
            },
            {
              name: 'Prefixada',
              identification: 'res-3',
              availableAmounts: [{ amount: 5, remuneration: null }],
            },
          ],
        }),
      ).toEqual([
        { externalId: 'res-1', name: 'Viagem', amountCents: 100030, cdiBps: 12000 },
        { externalId: 'res-2', name: 'Caixinha', amountCents: 3000, cdiBps: null },
        { externalId: 'res-3', name: 'Prefixada', amountCents: 500, cdiBps: null },
      ]);
    });

    it('distingue "sem caixinhas" de "a fonte não informou"', () => {
      expect(reservesOf({ hasReservedBalance: false, reservedBalances: null })).toEqual([]);
      expect(reservesOf({ hasReservedBalance: true, reservedBalances: [] })).toEqual([]);
      expect(reservesOf({ hasReservedBalance: true, reservedBalances: null })).toBeUndefined();
      expect(reservesOf(null)).toBeUndefined();
    });

    it('caixinha sem nenhuma faixa está vazia', () => {
      const empty = { name: 'Viagem', identification: 'res-1', availableAmounts: [] };
      expect(reservesOf({ hasReservedBalance: true, reservedBalances: [empty] })).toEqual([
        { externalId: 'res-1', name: 'Viagem', amountCents: 0, cdiBps: null },
      ]);
    });

    it('caixinha incompleta não derruba a conta: vale como "não informou"', () => {
      const ok = { name: 'Viagem', identification: 'res-1', availableAmounts: [{ amount: 10, remuneration: null }] };
      for (const availableAmounts of [null, [{ amount: null, remuneration: null }]]) {
        expect(
          reservesOf({
            hasReservedBalance: true,
            reservedBalances: [ok, { name: 'Outra', identification: 'res-2', availableAmounts }],
          }),
        ).toBeUndefined();
      }
    });
  });
});
