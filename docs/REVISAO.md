# Revisão de PR — o que conferir

> Checklist de quem revisa. O fluxo de trabalho (branch, PR, testes) está no [`AGENTS.md`](../AGENTS.md).

- **Dinheiro:**
  - centavos inteiros e sinal (R1);
  - `forTotals` e contas fora dos totais (R11);
  - previstas (`projected`) fora de "última compra", totais e afins;
  - mães de divisão fora (`txLive`).
- **Recortes:** transações sempre pelos recortes de `server/ledger`. Join que multiplica linhas (etiquetas, por exemplo) só quando agrupa.
- **Equivalência:** otimização em lote tem de dar o mesmo número da versão um a um. Procure o caso de borda, por exemplo uma conta fora dos totais.
- **Camadas:**
  - nada em `src/app/` importa schema ou drizzle;
  - action chama comando;
  - `db` é o primeiro parâmetro.
- **R9:** nenhuma automação sobrescreve `user_edited_fields`.
- **Privacidade:** totais com `<Money>` sensível (padrão); `sensitive={false}` só em transação individual.
- **Interface:**
  - variantes de celular e desktop escondidas nas duas direções (`hidden md:flex` / `md:hidden`);
  - um estado `open` por Popover;
  - nada estoura 390 px.
- **Segredos:** logs pelo `logServerError` / `logServerWarn`; nunca token, endpoint de push ou dado de transação.
- **Spec:** critérios de aceite atendidos; pedidos explícitos do usuário preservados (exemplo: tabela categoria × forma no desktop da Análise).

**Merge:** sempre merge commit, nunca squash, e só com autorização do usuário. Em PRs empilhados, mude a base dos filhos para a `main` antes de apagar a branch do pai: apagar antes fecha os filhos.
