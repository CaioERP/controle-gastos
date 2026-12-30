import type { PaymentMethod } from '@/server/domain/enums';

/** Cor neutra para agregados ("Outras", "Sem categoria") e formas de pagamento secundárias. */
export const NEUTRAL_COLOR = '#9CA3AF';

/**
 * Cores fixas por forma de pagamento (R3): escala monocromática derivada da cor de marca,
 * validada nos temas claro e escuro para deixar as cores vivas reservadas às categorias.
 * Formas menos frequentes compartilham `NEUTRAL_COLOR` e dependem dos rótulos escritos ao lado.
 */
export const PAYMENT_METHOD_COLORS: Record<PaymentMethod, string> = {
  credit_card_single: '#005766', // cartão à vista
  debit_card: '#0e6f81', // débito
  credit_card_installment: '#29889c', // parcelado
  pix: '#4ca0b3', // Pix
  boleto: '#76b7c6', // boleto
  ted_doc: NEUTRAL_COLOR, // TED/DOC
  cash: NEUTRAL_COLOR, // dinheiro
  direct_debit: NEUTRAL_COLOR, // débito automático
  account_fee: NEUTRAL_COLOR, // tarifa
  other: NEUTRAL_COLOR, // outros
};

/** Paleta genérica para séries sem cor própria (ex.: estabelecimentos, "Outros"). */
export const GENERIC_PALETTE = [
  '#2563EB',
  '#F97316',
  '#16A34A',
  '#9333EA',
  '#DB2777',
  '#0891B2',
  '#CA8A04',
  '#4F46E5',
  '#DC2626',
  '#0D9488',
] as const;

export function paletteColor(index: number): string {
  return GENERIC_PALETTE[((index % GENERIC_PALETTE.length) + GENERIC_PALETTE.length) % GENERIC_PALETTE.length]!;
}

export function paymentMethodColor(key: string): string {
  return PAYMENT_METHOD_COLORS[key as PaymentMethod] ?? NEUTRAL_COLOR;
}

/** Cor de uma série: a do banco (categoria/instituição) ou, na falta, a da paleta genérica. */
export function seriesColor(color: string | null | undefined, index: number): string {
  return color ?? paletteColor(index);
}
