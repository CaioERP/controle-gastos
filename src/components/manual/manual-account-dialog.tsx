'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { createManualAccountAction } from '@/app/(app)/contas/actions';
import { parseOptionalAmount } from '@/components/catalog/catalog-helpers';
import { FormField } from '@/components/forms/form-field';
import { MoneyInput } from '@/components/forms/money-input';
import { SelectField } from '@/components/forms/select-field';
import { useFormAction } from '@/components/forms/use-form-action';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ACCOUNT_TYPE_LABELS } from '@/server/domain/labels';

const MANUAL_TYPES = [
  { value: 'wallet', label: 'Carteira (dinheiro)' },
  { value: 'checking', label: ACCOUNT_TYPE_LABELS.checking },
  { value: 'savings', label: ACCOUNT_TYPE_LABELS.savings },
  { value: 'credit_card', label: ACCOUNT_TYPE_LABELS.credit_card },
  { value: 'benefit', label: 'Vale-refeição/alimentação' },
  { value: 'investment', label: ACCOUNT_TYPE_LABELS.investment },
] as const;

type ManualType = (typeof MANUAL_TYPES)[number]['value'];

function ManualAccountForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<ManualType>('wallet');
  const [initialBalance, setInitialBalance] = React.useState('');
  const [closingDay, setClosingDay] = React.useState('3');
  const [dueDay, setDueDay] = React.useState('10');
  const [creditLimit, setCreditLimit] = React.useState('');

  const { errors, clearError, resetErrors, pending, submit } = useFormAction({
    validate: () => {
      const next: Record<string, string> = {};
      if (!name.trim()) {
        next['manual-acc-name'] = 'Informe o nome da conta';
      }
      if (type === 'credit_card') {
        const cDay = Number(closingDay);
        const dDay = Number(dueDay);
        if (!Number.isInteger(cDay) || cDay < 1 || cDay > 31) {
          next['manual-acc-closing-day'] = 'Informe um dia de fechamento entre 1 e 31';
        }
        if (!Number.isInteger(dDay) || dDay < 1 || dDay > 31) {
          next['manual-acc-due-day'] = 'Informe um dia de vencimento entre 1 e 31';
        }
        if (creditLimit.trim() !== '') {
          const parsedLimit = parseOptionalAmount(creditLimit);
          if (parsedLimit === undefined || (parsedLimit !== null && parsedLimit < 0)) {
            next['manual-acc-limit'] = 'Informe um limite de crédito válido';
          }
        }
      } else if (initialBalance.trim() !== '' && parseOptionalAmount(initialBalance) === undefined) {
        next['manual-acc-balance'] = 'Informe um valor de saldo válido';
      }
      return next;
    },
    action: () => {
      const isCard = type === 'credit_card';
      const parsedBalance = !isCard && initialBalance.trim() !== '' ? parseOptionalAmount(initialBalance) : null;
      const parsedLimit = isCard && creditLimit.trim() !== '' ? parseOptionalAmount(creditLimit) : undefined;

      return createManualAccountAction({
        name: name.trim(),
        type,
        initialBalanceCents: parsedBalance ?? undefined,
        closingDay: isCard ? Number(closingDay) : undefined,
        dueDay: isCard ? Number(dueDay) : undefined,
        creditLimitCents: parsedLimit,
      });
    },
    successMessage: 'Conta manual criada com sucesso',
    onSuccess: onClose,
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4"
    >
      <FormField id="manual-acc-name" label="Nome da conta *" error={errors['manual-acc-name']}>
        <Input
          placeholder="Ex.: Carteira de dinheiro"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearError('manual-acc-name');
          }}
          maxLength={100}
        />
      </FormField>

      <FormField id="manual-acc-type" label="Tipo">
        <SelectField
          value={type}
          onChange={(e) => {
            setType(e.target.value as ManualType);
            resetErrors();
          }}
        >
          {MANUAL_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </SelectField>
      </FormField>

      {type === 'credit_card' ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              id="manual-acc-closing-day"
              label="Dia de fechamento *"
              error={errors['manual-acc-closing-day']}
            >
              <Input
                type="number"
                min={1}
                max={31}
                placeholder="3"
                value={closingDay}
                onChange={(e) => {
                  setClosingDay(e.target.value);
                  clearError('manual-acc-closing-day');
                }}
              />
            </FormField>

            <FormField
              id="manual-acc-due-day"
              label="Dia de vencimento *"
              error={errors['manual-acc-due-day']}
            >
              <Input
                type="number"
                min={1}
                max={31}
                placeholder="10"
                value={dueDay}
                onChange={(e) => {
                  setDueDay(e.target.value);
                  clearError('manual-acc-due-day');
                }}
              />
            </FormField>
          </div>

          <FormField
            id="manual-acc-limit"
            label="Limite total (R$)"
            hint="Opcional."
            error={errors['manual-acc-limit']}
          >
            <MoneyInput
              value={creditLimit}
              onChange={(e) => {
                setCreditLimit(e.target.value);
                clearError('manual-acc-limit');
              }}
            />
          </FormField>
        </>
      ) : (
        <FormField
          id="manual-acc-balance"
          label="Saldo inicial (R$)"
          hint="Opcional. Pode ser ajustado depois por lançamentos."
          error={errors['manual-acc-balance']}
        >
          <MoneyInput
            value={initialBalance}
            onChange={(e) => {
              setInitialBalance(e.target.value);
              clearError('manual-acc-balance');
            }}
          />
        </FormField>
      )}

      <DialogFooter className="mt-6">
        <DialogClose
          render={
            <Button type="button" variant="outline" disabled={pending}>
              Cancelar
            </Button>
          }
        />
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando...' : 'Criar conta'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ManualAccountDialog() {
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="default" size="sm" className="gap-1.5">
            <Plus className="size-4" />
            <span>Nova conta manual</span>
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Nova conta manual</DialogTitle>
          <DialogDescription>
            Cadastre uma conta, cartão ou carteira para lançamentos e importações sem sincronização automática.
          </DialogDescription>
        </DialogHeader>

        {open && <ManualAccountForm onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}
