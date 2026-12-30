'use client';

import * as React from 'react';
import { Target } from 'lucide-react';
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
import { FormField } from '@/components/forms/form-field';
import { MoneyInput } from '@/components/forms/money-input';
import { SelectField } from '@/components/forms/select-field';
import { useFormAction } from '@/components/forms/use-form-action';
import { SpendingLimitAlertRules } from './spending-limit-alert-rules';
import {
  formatAmountInput,
  parseOptionalAmount,
  categoryOptionGroups,
} from '@/components/catalog/catalog-helpers';
import { LIMIT_PERIODS, PAYMENT_METHODS, type LimitPeriod, type PaymentMethod } from '@/server/domain/enums';
import { LIMIT_PERIOD_LABELS, PAYMENT_METHOD_LABELS } from '@/server/domain/labels';
import type { CategoryTree } from '@/server/queries/catalog';
import type { SpendingLimitRow } from '@/server/queries/limits';
import { upsertSpendingLimitAction } from '@/app/(app)/limites/actions';

export type AccountOption = {
  id: string;
  name: string;
};

type SpendingLimitDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: CategoryTree[];
  accounts: AccountOption[];
  limit?: SpendingLimitRow | null;
  onSuccess?: () => void;
};

type SpendingLimitFormProps = {
  limit?: SpendingLimitRow | null;
  categories: CategoryTree[];
  accounts: AccountOption[];
  onCancel: () => void;
  onSuccess: () => void;
};

function SpendingLimitForm({
  limit,
  categories,
  accounts,
  onCancel,
  onSuccess,
}: SpendingLimitFormProps) {
  const isEditing = Boolean(limit);

  const [name, setName] = React.useState(limit?.name ?? '');
  const [categoryId, setCategoryId] = React.useState(limit?.categoryId ?? '');
  const [paymentMethod, setPaymentMethod] = React.useState<string>(limit?.paymentMethod ?? '');
  const [accountId, setAccountId] = React.useState(limit?.accountId ?? '');
  const [period, setPeriod] = React.useState<LimitPeriod>(limit?.period ?? 'monthly');
  const [amountStr, setAmountStr] = React.useState(
    limit ? formatAmountInput(limit.amountCents) : '',
  );

  const initialThresholds = limit?.thresholds ?? [80, 100];
  const [notify80, setNotify80] = React.useState(initialThresholds.includes(80));
  const [notify100, setNotify100] = React.useState(initialThresholds.includes(100));
  const [notifyPace, setNotifyPace] = React.useState(limit?.notifyPace ?? true);

  const expenseGroups = React.useMemo(
    () => categoryOptionGroups(categories, 'expense'),
    [categories],
  );

  const { errors, clearError, pending, submit } = useFormAction({
    validate: () => {
      const next: Record<string, string> = {};
      if (!name.trim()) {
        next['limit-name'] = 'Nome da meta é obrigatório';
      }
      const parsedCents = parseOptionalAmount(amountStr);
      if (parsedCents === null || parsedCents === undefined || parsedCents <= 0) {
        next['limit-amount'] = 'Informe um valor limite válido maior que zero';
      }
      return next;
    },
    action: () => {
      const parsedCents = parseOptionalAmount(amountStr)!;
      const thresholds: number[] = [];
      if (notify80) thresholds.push(80);
      if (notify100) thresholds.push(100);
      // Limiares fora de 80/100 (definidos fora do formulário) são preservados na edição.
      const extra = initialThresholds.filter((t) => t !== 80 && t !== 100);
      const merged = [...thresholds, ...extra].sort((a, b) => a - b);

      return upsertSpendingLimitAction({
        id: limit?.id,
        name: name.trim(),
        categoryId: categoryId || null,
        paymentMethod: (paymentMethod as PaymentMethod) || null,
        accountId: accountId || null,
        period,
        amountCents: parsedCents,
        thresholds: merged.length > 0 ? merged : [100],
        notifyPace,
        isActive: limit ? limit.isActive : true,
      });
    },
    successMessage: isEditing ? 'Meta atualizada com sucesso' : 'Meta criada com sucesso',
    errorMessage: 'Erro ao salvar meta',
    onSuccess,
  });

  function handleCategoryChange(newCatId: string) {
    setCategoryId(newCatId);
    if (!name.trim() && newCatId) {
      for (const group of expenseGroups) {
        if (group.root.id === newCatId) {
          setName(group.root.label);
          clearError('limit-name');
          break;
        }
        const child = group.children.find((c) => c.id === newCatId);
        if (child) {
          setName(child.label.split(' › ')[1] || child.label);
          clearError('limit-name');
          break;
        }
      }
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-4 py-2"
    >
      <FormField id="limit-name" label="Nome da meta *" error={errors['limit-name']}>
        <Input
          placeholder="Ex: Alimentação, Lazer no fim de semana"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearError('limit-name');
          }}
        />
      </FormField>

      <FormField id="limit-category" label="Categoria (opcional)">
        <SelectField value={categoryId} onChange={(e) => handleCategoryChange(e.target.value)}>
          <option value="">Qualquer categoria</option>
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
        <FormField id="limit-payment-method" label="Forma de pagamento">
          <SelectField value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
            <option value="">Qualquer forma</option>
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>
                {PAYMENT_METHOD_LABELS[pm]}
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="limit-account" label="Conta / Cartão">
          <SelectField value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Qualquer conta</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
              </option>
            ))}
          </SelectField>
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField id="limit-period" label="Período">
          <SelectField value={period} onChange={(e) => setPeriod(e.target.value as LimitPeriod)}>
            {LIMIT_PERIODS.map((p) => (
              <option key={p} value={p}>
                {LIMIT_PERIOD_LABELS[p]}
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="limit-amount" label="Valor limite *" error={errors['limit-amount']}>
          <MoneyInput
            value={amountStr}
            onChange={(e) => {
              setAmountStr(e.target.value);
              clearError('limit-amount');
            }}
          />
        </FormField>
      </div>

      <SpendingLimitAlertRules
        notify80={notify80}
        notify100={notify100}
        notifyPace={notifyPace}
        onNotify80Change={setNotify80}
        onNotify100Change={setNotify100}
        onNotifyPaceChange={setNotifyPace}
      />

      <DialogFooter className="gap-2 sm:gap-0 pt-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando...' : isEditing ? 'Salvar alterações' : 'Criar meta'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function SpendingLimitDialog({
  open,
  onOpenChange,
  categories,
  accounts,
  limit,
  onSuccess,
}: SpendingLimitDialogProps) {
  const isEditing = Boolean(limit);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Target className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>{isEditing ? 'Editar Meta de Gastos' : 'Nova Meta de Gastos'}</DialogTitle>
              <DialogDescription>
                Defina um limite de valor para acompanhar seu ritmo de consumo.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {open && (
          <SpendingLimitForm
            key={limit?.id ?? 'new'}
            limit={limit}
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
