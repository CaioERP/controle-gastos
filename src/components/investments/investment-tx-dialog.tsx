'use client';

import * as React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/forms/form-field';
import { MoneyInput } from '@/components/forms/money-input';
import { SelectField } from '@/components/forms/select-field';
import { useFormAction } from '@/components/forms/use-form-action';
import { today } from '@/server/domain/dates';
import { toCents } from '@/server/domain/money';
import { INVESTMENT_TX_TYPES, type InvestmentTxType } from '@/server/domain/enums';
import { INVESTMENT_TX_TYPE_LABELS } from '@/server/domain/labels';
import { recordInvestmentTransactionAction } from '@/app/(app)/investimentos/actions';
import { parseCentsInput, parseQuantityInput } from './input-format';

type InvestmentTxDialogProps = {
  holdings: Array<{ id: string; assetName: string; ticker: string | null; institutionName: string }>;
  defaultHoldingId?: string;
  defaultType?: InvestmentTxType;
  trigger?: React.ReactNode;
};

function InvestmentTxForm({
  holdings,
  defaultHoldingId,
  defaultType = 'income',
  onClose,
}: Omit<InvestmentTxDialogProps, 'trigger'> & { onClose: () => void }) {
  const [holdingId, setHoldingId] = React.useState(defaultHoldingId ?? holdings[0]?.id ?? '');
  const [type, setType] = React.useState<InvestmentTxType>(defaultType);
  const [date, setDate] = React.useState(today());
  const [amount, setAmount] = React.useState('');
  const [tax, setTax] = React.useState('');
  const [quantity, setQuantity] = React.useState('');
  const [unitPrice, setUnitPrice] = React.useState('');
  const [description, setDescription] = React.useState(
    defaultType === 'income' ? 'Dividendo / Rendimento' : '',
  );

  const showTradeFields = type === 'buy' || type === 'sell';

  const { errors, clearError, pending, submit } = useFormAction({
    validate: () => {
      const next: Record<string, string> = {};
      if (!holdingId) next.holding = 'Selecione o ativo de investimento';
      if (!date) next.date = 'Informe a data da operação';

      const amountCents = parseCentsInput(amount);
      if (amountCents === null) {
        next.amount = amount.trim() ? 'Valor monetário inválido' : 'Informe o valor da operação';
      } else if (amountCents <= 0) {
        next.amount = 'O valor deve ser maior que zero';
      }

      if (tax.trim()) {
        const taxCents = parseCentsInput(tax);
        if (taxCents === null) {
          next.tax = 'Valor monetário inválido';
        } else if (taxCents < 0) {
          next.tax = 'O imposto retido não pode ser negativo';
        } else if (amountCents !== null && amountCents > 0 && taxCents > amountCents) {
          next.tax = 'O imposto retido não pode ser maior que o valor bruto';
        }
      }

      if (showTradeFields) {
        if (quantity.trim()) {
          const qty = parseQuantityInput(quantity);
          if (!qty.ok) next.qty = qty.message;
        }
        if (unitPrice.trim() && parseCentsInput(unitPrice) === null) {
          next.unitPrice = 'Valor monetário inválido';
        }
      }
      return next;
    },
    action: () => {
      const amountCents = toCents(amount);
      const taxCents = tax.trim() ? toCents(tax) : 0;
      const unitPriceCents = showTradeFields && unitPrice.trim() ? toCents(unitPrice) : null;
      const qtyResult = showTradeFields && quantity.trim() ? parseQuantityInput(quantity) : null;

      return recordInvestmentTransactionAction({
        holdingId,
        type,
        date,
        amountCents,
        taxCents,
        quantity: qtyResult && qtyResult.ok ? qtyResult.value : null,
        unitPriceCents,
        description: description.trim() || null,
      });
    },
    successMessage:
      type === 'income' ? 'Provento registrado com sucesso' : 'Movimentação registrada com sucesso',
    errorMessage: 'Erro ao registrar movimentação',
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
      <DialogHeader>
        <DialogTitle>
          {type === 'income' ? 'Registrar provento / rendimento' : 'Lançar movimentação'}
        </DialogTitle>
        <DialogDescription>
          {type === 'income'
            ? 'Lance dividendos, JCP ou rendimentos de FIIs creditados na conta.'
            : 'Registre compras adicionais, resgates parciais ou totais de ativos.'}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        <FormField id="holding" label="Ativo / Posição" error={errors.holding}>
          <SelectField
            value={holdingId}
            onChange={(e) => {
              setHoldingId(e.target.value);
              clearError('holding');
            }}
          >
            {holdings.map((h) => (
              <option key={h.id} value={h.id}>
                {h.assetName} {h.ticker ? `(${h.ticker})` : ''} — {h.institutionName}
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="type" label="Tipo de operação">
          <SelectField
            value={type}
            onChange={(e) => setType(e.target.value as InvestmentTxType)}
          >
            {INVESTMENT_TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {INVESTMENT_TX_TYPE_LABELS[t]}
              </option>
            ))}
          </SelectField>
        </FormField>

        <FormField id="date" label="Data da operação" error={errors.date}>
          <Input
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              clearError('date');
            }}
          />
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField id="amount" label="Valor bruto (R$)" error={errors.amount}>
            <MoneyInput
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                clearError('amount');
              }}
              placeholder="Ex.: 120,50"
            />
          </FormField>

          <FormField id="tax" label="Imposto retido (R$)" error={errors.tax}>
            <MoneyInput
              value={tax}
              onChange={(e) => {
                setTax(e.target.value);
                clearError('tax');
              }}
              placeholder="Ex.: 15,00"
            />
          </FormField>
        </div>

        {showTradeFields ? (
          <div className="grid grid-cols-2 gap-3">
            <FormField id="qty" label="Quantidade" error={errors.qty}>
              <Input
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  clearError('qty');
                }}
                placeholder="Ex.: 10 ou 0,015"
                inputMode="decimal"
              />
            </FormField>

            <FormField id="unitPrice" label="Preço unitário (R$)" error={errors.unitPrice}>
              <MoneyInput
                value={unitPrice}
                onChange={(e) => {
                  setUnitPrice(e.target.value);
                  clearError('unitPrice');
                }}
                placeholder="Ex.: 41,20"
              />
            </FormField>
          </div>
        ) : null}

        <FormField id="description" label="Descrição">
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Ex.: Dividendo mensal, Rendimento FII, JCP"
          />
        </FormField>
      </div>

      <DialogFooter className="flex items-center justify-end gap-2 pt-2">
        <DialogClose
          render={
            <Button type="button" variant="outline" size="sm" disabled={pending}>
              Cancelar
            </Button>
          }
        />
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? 'Salvando...' : 'Salvar'}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function InvestmentTxDialog({
  holdings,
  defaultHoldingId,
  defaultType = 'income',
  trigger,
}: InvestmentTxDialogProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          (trigger as React.ReactElement) ?? (
            <Button size="sm" variant="outline" className="gap-1.5">
              <Plus className="size-4" />
              <span>{defaultType === 'income' ? 'Registrar provento' : 'Lançar movimentação'}</span>
            </Button>
          )
        }
      />

      <DialogContent className="sm:max-w-md">
        <InvestmentTxForm
          holdings={holdings}
          defaultHoldingId={defaultHoldingId}
          defaultType={defaultType}
          onClose={() => setOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
