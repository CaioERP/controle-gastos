'use client';

import * as React from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { createManualTransactionAction } from '@/app/(app)/transacoes/actions';
import { parseOptionalAmount } from '@/components/catalog/catalog-helpers';
import { FormField } from '@/components/forms/form-field';
import { MoneyInput } from '@/components/forms/money-input';
import { SelectField } from '@/components/forms/select-field';
import { useFormAction } from '@/components/forms/use-form-action';
import type { FlatCategory } from '@/components/transactions/tx-utils';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { AccountType, PaymentMethod, TxKind } from '@/server/domain/enums';
import { PAYMENT_METHOD_LABELS } from '@/server/domain/labels';
import type { CategoryTree } from '@/server/queries/catalog';
import { ManualTransactionCategoryField } from './manual-transaction-category-field';

export type ManualAccountOption = {
  id: string;
  name: string;
  type: AccountType;
  institutionName: string;
  institutionColor: string;
};

type ManualTransactionDialogProps = {
  accounts: ManualAccountOption[];
  categories: CategoryTree[];
  today: string;
};

const MANUAL_PAYMENT_METHODS: PaymentMethod[] = [
  'cash', 'pix', 'debit_card', 'ted_doc', 'boleto', 'direct_debit', 'account_fee', 'other',
];

function ManualTransactionForm({
  accounts,
  categories,
  today,
  onClose,
}: ManualTransactionDialogProps & { onClose: () => void }) {
  const [kind, setKind] = React.useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [date, setDate] = React.useState(today);
  const [accountId, setAccountId] = React.useState<string>(accounts[0]?.id ?? '');
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>(() =>
    accounts[0]?.type === 'wallet' ? 'cash' : 'pix',
  );
  const [selectedCat, setSelectedCat] = React.useState<FlatCategory | null>(null);
  const [notes, setNotes] = React.useState('');
  const keepOpenRef = React.useRef(false);

  const currentAccountId = accountId || accounts[0]?.id || '';

  const { errors, clearError, pending, submit } = useFormAction({
    validate: () => {
      const next: Record<string, string> = {};
      const parsed = parseOptionalAmount(amount);
      if (parsed === undefined || parsed === null || parsed <= 0) {
        next['tx-amount'] = 'Informe um valor válido maior que zero';
      }
      if (!date) {
        next['tx-date'] = 'Informe a data do lançamento';
      }
      if (!description.trim()) {
        next['tx-desc'] = 'Informe a descrição do lançamento';
      }
      if (!currentAccountId) {
        next['tx-acc'] = 'Selecione uma conta manual';
      }
      return next;
    },
    action: () => {
      const parsed = parseOptionalAmount(amount)!;
      // Sinal R1: despesa negativa, receita positiva
      const amountCents = kind === 'expense' ? -parsed : parsed;
      return createManualTransactionAction({
        accountId: currentAccountId,
        date,
        amountCents,
        description: description.trim(),
        kind: kind as TxKind,
        paymentMethod,
        categoryId: selectedCat?.id ?? null,
        notes: notes.trim() ? notes.trim() : null,
      });
    },
    successMessage: kind === 'expense' ? 'Despesa lançada com sucesso' : 'Receita lançada com sucesso',
    onSuccess: () => {
      if (keepOpenRef.current) {
        keepOpenRef.current = false;
        setAmount('');
        setDescription('');
      } else {
        onClose();
      }
    },
  });

  const handleAccountChange = (newAccId: string) => {
    setAccountId(newAccId);
    clearError('tx-acc');
    const acc = accounts.find((a) => a.id === newAccId);
    if (acc) {
      setPaymentMethod(acc.type === 'wallet' ? 'cash' : 'pix');
    }
  };

  const handleKindChange = (newKind: 'expense' | 'income') => {
    setKind(newKind);
    // Ao alternar entre despesa e receita, reseta a categoria selecionada para evitar incompatibilidade
    setSelectedCat(null);
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        keepOpenRef.current = false;
        submit();
      }}
      className="space-y-4"
    >
      {/* Alternador Despesa / Receita */}
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm font-medium">
        <button
          type="button"
          onClick={() => handleKindChange('expense')}
          className={`rounded-md py-1.5 transition-colors ${
            kind === 'expense'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Despesa
        </button>
        <button
          type="button"
          onClick={() => handleKindChange('income')}
          className={`rounded-md py-1.5 transition-colors ${
            kind === 'income'
              ? 'bg-background text-foreground shadow-xs font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Receita
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id="tx-amount" label="Valor (R$) *" error={errors['tx-amount']}>
          <MoneyInput
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              clearError('tx-amount');
            }}
          />
        </FormField>

        <FormField id="tx-date" label="Data *" error={errors['tx-date']}>
          <Input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              clearError('tx-date');
            }}
          />
        </FormField>
      </div>

      <FormField id="tx-desc" label="Descrição *" error={errors['tx-desc']}>
        <Input
          placeholder="Ex.: Almoço no restaurante, Salário..."
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            clearError('tx-desc');
          }}
          maxLength={200}
        />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField id="tx-acc" label="Conta manual" error={errors['tx-acc']}>
          <SelectField value={currentAccountId} onChange={(e) => handleAccountChange(e.target.value)}>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({acc.institutionName})
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="tx-payment" label="Forma de pagamento">
          <SelectField
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
          >
            {MANUAL_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </SelectField>
        </FormField>
      </div>

      <ManualTransactionCategoryField
        categories={categories}
        kind={kind}
        selectedCat={selectedCat}
        onSelect={setSelectedCat}
      />

      <FormField id="tx-notes" label="Observações">
        <Textarea
          placeholder="Anotações opcionais..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={1000}
          rows={2}
        />
      </FormField>

      <DialogFooter className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <DialogClose
          render={
            <Button type="button" variant="outline" disabled={pending}>
              Cancelar
            </Button>
          }
        />
        <Button
          type="button"
          variant="secondary"
          disabled={pending}
          onClick={() => {
            keepOpenRef.current = true;
            submit();
          }}
        >
          Salvar e lançar outro
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando...' : 'Salvar'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ManualTransactionDialog({ accounts, categories, today }: ManualTransactionDialogProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <Button
        type="button"
        variant="default"
        size="icon"
        aria-label="Nova transação"
        onClick={() => setOpen(true)}
        className="size-11 md:hidden"
      >
        <Plus className="size-5" />
      </Button>
      <Button
        type="button"
        variant="default"
        size="sm"
        onClick={() => setOpen(true)}
        className="hidden gap-1.5 md:inline-flex"
      >
        <Plus className="size-4" />
        <span>Novo lançamento</span>
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Novo lançamento manual</DialogTitle>
          <DialogDescription>
            Registre uma despesa ou receita em uma conta manual.
          </DialogDescription>
        </DialogHeader>

        {accounts.length === 0 ? (
          <div className="space-y-4 py-4">
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-4 text-sm text-warning">
              <p className="font-medium">Nenhuma conta manual disponível</p>
              <p className="mt-1 text-xs">
                Para fazer lançamentos manuais, você precisa primeiro criar uma carteira ou conta manual.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <DialogClose render={<Button type="button" variant="outline">Fechar</Button>} />
              <Button render={<Link href="/contas" />}>Ir para Contas e cartões</Button>
            </div>
          </div>
        ) : (
          <ManualTransactionForm
            accounts={accounts}
            categories={categories}
            today={today}
            onClose={() => setOpen(false)}
          />
        )}
        </DialogContent>
      </Dialog>
    </>
  );
}