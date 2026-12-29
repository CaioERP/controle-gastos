'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';

type SpendingLimitAlertRulesProps = {
  notify80: boolean;
  notify100: boolean;
  notifyPace: boolean;
  onNotify80Change: (checked: boolean) => void;
  onNotify100Change: (checked: boolean) => void;
  onNotifyPaceChange: (checked: boolean) => void;
};

/** Seção de regras de alerta do formulário de meta de gastos. */
export function SpendingLimitAlertRules({
  notify80,
  notify100,
  notifyPace,
  onNotify80Change,
  onNotify100Change,
  onNotifyPaceChange,
}: SpendingLimitAlertRulesProps) {
  return (
    <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3">
      <span className="text-xs font-semibold text-foreground">Regras de Alerta</span>

      <div className="flex items-center gap-2">
        <Checkbox
          id="limit-notify-80"
          checked={notify80}
          onCheckedChange={(checked) => onNotify80Change(checked === true)}
        />
        <label htmlFor="limit-notify-80" className="text-xs cursor-pointer select-none">
          Avisar ao atingir 80% do limite
        </label>
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id="limit-notify-100"
          checked={notify100}
          onCheckedChange={(checked) => onNotify100Change(checked === true)}
        />
        <label htmlFor="limit-notify-100" className="text-xs cursor-pointer select-none">
          Avisar ao atingir 100% (limite estourado)
        </label>
      </div>

      <div className="flex items-center justify-between pt-1 border-t border-border/40">
        <div className="space-y-0.5">
          <label htmlFor="limit-notify-pace" className="text-xs font-medium cursor-pointer">
            Alerta de ritmo acelerado
          </label>
          <p className="text-[11px] text-muted-foreground">
            Projeta o gasto diário e avisa se o teto for ultrapassado antes do fim do período.
          </p>
        </div>
        <Switch
          id="limit-notify-pace"
          checked={notifyPace}
          onCheckedChange={onNotifyPaceChange}
          size="sm"
        />
      </div>
    </div>
  );
}
