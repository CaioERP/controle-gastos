export type ProviderCategorySeed = {
  providerCategoryId: string;
  providerCategoryName: string;
  /** null = categoria da fonte que indica natureza (transferência, pagamento de fatura…), não categoria de gasto. */
  categorySlug: string | null;
};

const entry = (
  providerCategoryId: string,
  providerCategoryName: string,
  categorySlug: string,
): ProviderCategorySeed => ({ providerCategoryId, providerCategoryName, categorySlug });

/**
 * Mapa das categorias da Pluggy para as nossas, com `categoryId`/`category` vistos em contas reais.
 * Ficam de fora, de propósito:
 * - genéricas ou enganosas: Shopping (08000000), Services (07000000), Bookstore (08060000, usada para a Amazon),
 *   Automotive (19050000), Insurance (20000000) e Other (99999999);
 * - as de natureza (investimentos 03000000, transferências 04xxxxxx e 05xxxxxx), tratadas em `classify-kind.ts`.
 *
 * Bancos já criados recebem entradas novas por migration (a primeira carga é a `0009_pluggy_category_map`).
 */
export const PLUGGY_CATEGORY_SEED: ProviderCategorySeed[] = [
  entry('01010000', 'Salary', 'salario'),
  entry('02010000', 'Late payment and overdraft costs', 'impostos-taxas'),
  entry('02020000', 'Interests charged', 'impostos-taxas'),
  entry('03060000', 'Proceeds interests and dividends', 'rendimentos'),
  entry('07010000', 'Telecommunications', 'moradia-internet-telefone'),
  entry('07010001', 'Internet', 'moradia-internet-telefone'),
  entry('07020000', 'Education', 'educacao'),
  entry('07020003', 'School', 'educacao-cursos'),
  entry('07030000', 'Wellness and fitness', 'saude-academia'),
  entry('07030001', 'Gyms and fitness centers', 'saude-academia'),
  entry('07030002', 'Sports practice', 'saude-academia'),
  entry('07030003', 'Wellness', 'cuidados-pessoais'),
  entry('07040003', 'Cinema, theater and concerts', 'lazer-eventos'),
  entry('08010000', 'Online shopping', 'compras'),
  entry('08020000', 'Electronics', 'compras-eletronicos'),
  entry('08040000', 'Clothing', 'compras-vestuario'),
  entry('08080000', 'Office supplies', 'compras'),
  entry('09000000', 'Digital services', 'assinaturas'),
  entry('10000000', 'Groceries', 'alimentacao-mercado'),
  entry('11000000', 'Food and drinks', 'alimentacao'),
  entry('11010000', 'Eating out', 'alimentacao-restaurante'),
  entry('11020000', 'Food delivery', 'alimentacao-delivery'),
  entry('15000000', 'Taxes', 'impostos-taxas'),
  entry('15010000', 'Income taxes', 'impostos-taxas'),
  entry('15030000', 'Tax on financial operations', 'impostos-taxas'),
  entry('16000000', 'Bank fees', 'impostos-taxas'),
  entry('16030000', 'Credit card fees', 'impostos-taxas'),
  entry('17000000', 'Housing', 'moradia'),
  entry('17020000', 'Utilities', 'moradia'),
  entry('17020002', 'Electricity', 'moradia-energia'),
  entry('17020003', 'Gas', 'moradia'),
  entry('17030000', 'Houseware', 'compras-casa'),
  entry('18000000', 'Healthcare', 'saude'),
  entry('18010000', 'Dentist', 'saude-consultas'),
  entry('18020000', 'Pharmacy', 'saude-farmacia'),
  entry('19010000', 'Taxi and ride-hailing', 'transporte-app'),
  entry('19050001', 'Gas stations', 'transporte-combustivel'),
  entry('19050002', 'Parking', 'transporte-estacionamento-pedagio'),
  entry('19050003', 'Tolls and in vehicle payment', 'transporte-estacionamento-pedagio'),
  entry('19050004', 'Vehicle ownership taxes and fees', 'transporte-manutencao'),
  entry('19050005', 'Vehicle maintenance', 'transporte-manutencao'),
  entry('21000000', 'Leisure', 'lazer'),
];

/** Equivalência por nome (inglês, como a Pluggy devolve). A ordem importa: regras mais específicas primeiro. */
const NAME_RULES: Array<[RegExp, string | null]> = [
  [/food delivery/i, 'alimentacao-delivery'],
  [/groceries|supermarket/i, 'alimentacao-mercado'],
  [/eating out|restaurant/i, 'alimentacao-restaurante'],
  [/taxi|ride.?hailing/i, 'transporte-app'],
  [/gas station|fuel/i, 'transporte-combustivel'],
  [/public transport/i, 'transporte-publico'],
  [/parking|toll/i, 'transporte-estacionamento-pedagio'],
  [/pharmac/i, 'saude-farmacia'],
  [/health insurance/i, 'saude-plano'],
  [/gym|fitness/i, 'saude-academia'],
  [/streaming/i, 'lazer-streaming'],
  [/gaming|video games/i, 'lazer-jogos'],
  [/\brent\b/i, 'moradia-aluguel'],
  [/electricity/i, 'moradia-energia'],
  [/\bwater\b/i, 'moradia-agua'],
  [/telecom|internet/i, 'moradia-internet-telefone'],
  [/clothing/i, 'compras-vestuario'],
  [/electronics/i, 'compras-eletronicos'],
  [/online shopping/i, 'compras'],
  [/education|bookstore/i, 'educacao'],
  [/\bpets?\b/i, 'pets'],
  [/travel|airline|hotel/i, 'viagem'],
  [/\btax(es)?\b|bank fee/i, 'impostos-taxas'],
  [/salary/i, 'salario'],
  [/interest|investment income/i, 'rendimentos'],
  [/transfer|credit card payment|investment/i, null],
];

/**
 * Sugere a nossa categoria (slug) para um nome de categoria da Pluggy.
 * Retorna `null` para categorias de natureza (ignorar) e `undefined` quando não há equivalência conhecida.
 */
export function suggestCategorySlug(providerCategoryName: string): string | null | undefined {
  for (const [pattern, slug] of NAME_RULES) {
    if (pattern.test(providerCategoryName)) return slug;
  }
  return undefined;
}
