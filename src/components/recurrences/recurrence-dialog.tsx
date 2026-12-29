'use client';

import * as React from 'react';
import { Repeat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { FormField } from '@/components/forms/form-field';
import { MoneyInput } from '@/components/forms/money-input';
import { SelectField } from '@/components/forms/select-field';
import { useFormAction } from '@/components/forms/use-form-action';
import {
  formatAmountInput,
  parseOptionalAmount,
  categoryOptionGroups,
} from '@/components/catalog/catalog-helpers';
import {
  PAYMENT_METHODS, RECURRENCE_FREQUENCIES, type PaymentMethod, type RecurrenceFrequency,
} from '@/server/domain/enums';
import { PAYMENT_METHOD_LABELS, RECURRENCE_FREQUENCY_LABELS } from '@/server/domain/labels';
import type { CategoryTree } from '@/server/queries/catalog';
import type { RecurrenceRow } from '@/server/queries/recurrences';
import { upsertRecurrenceAction } from '@/app/(app)/assinaturas/actions';

export type AccountOption = { id: string; name: string };

type RecurrenceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: CategoryTree[];
  accounts: AccountOption[];
  recurrence?: RecurrenceRow | null;
  onSuccess?: () => void;
};

type RecurrenceFormProps = {
  recurrence?: RecurrenceRow | null;
  categories: CategoryTree[];
  accounts: AccountOption[];
  onCancel: () => void;
  onSuccess: () => void;
};

function RecurrenceForm({ recurrence, categories, accounts, onCancel, onSuccess }: RecurrenceFormProps) {
  const isEditing = Boolean(recurrence);

  const [description, setDescription] = React.useState(recurrence?.description ?? '');
  const [categoryId, setCategoryId] = React.useState(recurrence?.categoryId ?? '');
  const [accountId, setAccountId] = React.useState(recurrence?.accountId ?? '');
  const [paymentMethod, setPaymentMethod] = React.useState<string>(recurrence?.paymentMethod ?? '');
  const [frequency, setFrequency] = React.useState<RecurrenceFrequency>(recurrence?.frequency ?? 'monthly');
  const [expectedDay, setExpectedDay] = React.useState<string>(
    recurrence?.expectedDay ? recurrence.expectedDay.toString() : '',
  );
  const [amountStr, setAmountStr] = React.useState(recurrence ? formatAmountInput(recurrence.amountCents) : '');
  const [isSubscription, setIsSubscription] = React.useState(recurrence?.isSubscription ?? true);

  const expenseGroups = React.useMemo(() => categoryOptionGroups(categories, 'expense'), [categories]);

  const { errors, clearError, pending, submit } = useFormAction({
    validate: () => {
      const next: Record<string, string> = {};
      if (!description.trim()) {
        next['rec-description'] = 'Descrição é obrigatória';
      }
      if (expectedDay.trim()) {
        const dayNum = Number(expectedDay);
        if (!Number.isInteger(dayNum) || dayNum < 1 || dayNum > 31) {
          next['rec-day'] = 'Dia do mês deve ser entre 1 e 31';
        }
      }
      const parsedCents = parseOptionalAmount(amountStr);
      if (parsedCents === null || parsedCents === undefined || parsedCents <= 0) {
        next['rec-amount'] = 'Informe um valor válido maior que zero';
      }
      return next;
    },
    action: () => {
      const parsedCents = parseOptionalAmount(amountStr)!;
      const parsedDay = expectedDay.trim() ? Number(expectedDay) : null;
      return upsertRecurrenceAction({
        id: recurrence?.id,
        description: description.trim(),
        categoryId: categoryId || null,
        accountId: accountId || null,
        paymentMethod: (paymentMethod as PaymentMethod) || null,
        frequency,
        expectedDay: parsedDay,
        amountCents: parsedCents,
        isSubscription,
        status: recurrence ? recurrence.status : 'active',
        autoDetected: recurrence ? recurrence.autoDetected : false,
      });
    },
    successMessage: isEditing
      ? 'Recorrência atualizada com sucesso'
      : 'Recorrência cadastrada com sucesso',
    errorMessage: 'Erro ao salvar recorrência',
    onSuccess,
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4 py-2"
    >
      <FormField id="rec-description" label="Descrição / Serviço *" error={errors['rec-description']}>
        <Input
          placeholder="Ex: Netflix, Aluguel, Academia"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            clearError('rec-description');
          }}
        />
      </FormField>

      <FormField id="rec-category" label="Categoria">
        <SelectField value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Sem categoria</option>
          {expenseGroups.map((group) => (
            <optgroup key={group.root.id} label={group.root.label}>
              <option value={group.root.id}>{group.root.label} (todas)</option>
              {group.children.map((child) => (
                <option key={child.id} value={child.id}>
                  {child.label}
                </option>
              ))}
            </optgroup>
          ))}
        </SelectField>
      </FormField>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField id="rec-payment-method" label="Forma de pagamento">
          <SelectField value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
            <option value="">Indefinida</option>
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>
                {PAYMENT_METHOD_LABELS[pm]}
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="rec-account" label="Conta / Cartão">
          <SelectField value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Indefinida</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </SelectField>
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FormField id="rec-frequency" label="Frequência">
          <SelectField
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
          >
            {RECURRENCE_FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {RECURRENCE_FREQUENCY_LABELS[f]}
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="rec-day" label="Dia previsto" error={errors['rec-day']}>
          <Input
            type="number"
            min={1}
            max={31}
            placeholder="Ex: 10"
            value={expectedDay}
            onChange={(e) => {
              setExpectedDay(e.target.value);
              clearError('rec-day');
            }}
          />
        </FormField>

        <FormField id="rec-amount" label="Valor *" error={errors['rec-amount']}>
          <MoneyInput
            value={amountStr}
            onChange={(e) => {
              setAmountStr(e.target.value);
              clearError('rec-amount');
            }}
          />
        </FormField>
      </div>

      {/* Switch Assinatura */}
      <div className="flex items-center justify-between rounded-lg border bg-muted/20 p-3">
        <div className="space-y-0.5">
          <label htmlFor="rec-is-sub" className="text-xs font-medium cursor-pointer">
            É uma assinatura de serviço
          </label>
          <p className="text-[11px] text-muted-foreground">
            Marque para serviços contínuos (streaming, academia, software etc.).
          </p>
        </div>
        <Switch
          id="rec-is-sub"
          checked={isSubscription}
          onCheckedChange={setIsSubscription}
          size="sm"
        />
      </div>

      <DialogFooter className="gap-2 sm:gap-0 pt-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando...' : isEditing ? 'Salvar alterações' : 'Cadastrar'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function RecurrenceDialog({
  open,
  onOpenChange,
  categories,
  accounts,
  recurrence,
  onSuccess,
}: RecurrenceDialogProps) {
  const isEditing = Boolean(recurrence);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Repeat className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>
                {isEditing ? 'Editar Assinatura / Recorrência' : 'Nova Assinatura / Recorrência'}
              </DialogTitle>
              <DialogDescription>
                Cadastre despesas fixas ou serviços recorrentes para controle de compromissos.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {open && (
          <RecurrenceForm
            key={recurrence?.id ?? 'new'}
            recurrence={recurrence}
            categories={categories}
            accounts={accounts}
            onCancel={() => onOpenChange(false)}
            onSuccess={() => {
              onOpenChange(false);
              onSuccess?.();
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
