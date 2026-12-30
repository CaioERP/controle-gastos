/** Dinheiro separado dentro da conta (caixinha, cofrinho). Fica fora de `accounts.balance_cents`. */
export type AccountReserve = {
  externalId: string;
  name: string;
  amountCents: number;
  cdiBps: number | null; // rendimento em % do CDI: 12000 = 120% do CDI
};

export function sumReservesCents(reserves: AccountReserve[]): number {
  return reserves.reduce((sum, r) => sum + r.amountCents, 0);
}
