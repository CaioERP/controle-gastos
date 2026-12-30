import { Money } from '@/components/format/money';
import type { AccountReserve } from '@/server/domain/reserves';

/** Caixinhas da conta, listadas logo abaixo dela. */
export function AccountReserves({ reserves }: { reserves: AccountReserve[] }) {
  if (reserves.length === 0) return null;

  return (
    <ul aria-label="Caixinhas" className="ml-1 mr-10 mt-2 space-y-1.5 border-l border-border/60 pl-4">
      {reserves.map((r) => (
        <li key={r.externalId} className="flex items-baseline justify-between gap-3 text-xs">
          <span className="min-w-0 truncate text-muted-foreground">
            <span className="text-foreground">{r.name}</span>
            {r.cdiBps !== null && ` · ${(r.cdiBps / 100).toLocaleString('pt-BR')}% do CDI`}
          </span>
          <Money cents={r.amountCents} className="shrink-0" />
        </li>
      ))}
    </ul>
  );
}
