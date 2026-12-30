// Taxa de queima do orçamento de erro em múltiplas janelas (Google SRE
// Workbook, capítulo 5): alerta só com limiar cruzado na janela longa e
// na curta ao mesmo tempo, para não chamar por rajada já encerrada.
// Uso: node scripts/taxa-de-queima.mjs <orcamento> <errosLonga>
//   <totalLonga> <errosCurta> <totalCurta> <limiar>
// Exemplo: orçamento 0,005, 15 erros em 1000 na longa e 2 em 50 na
// curta, limiar 14,4: queima longa 3 e curta 8, sem chamado.
const [orcamento, errosLonga, totalLonga, errosCurta, totalCurta, limiar] =
  process.argv.slice(2).map(Number);
const valores = [orcamento, errosLonga, totalLonga, errosCurta, totalCurta, limiar];
if (valores.some((v) => !Number.isFinite(v)) || orcamento <= 0 || totalLonga <= 0
    || totalCurta <= 0 || limiar <= 0) {
  console.error("uso: node scripts/taxa-de-queima.mjs <orcamento> <errosLonga> <totalLonga> <errosCurta> <totalCurta> <limiar>");
  process.exit(2);
}
const queimaLonga = errosLonga / totalLonga / orcamento;
const queimaCurta = errosCurta / totalCurta / orcamento;
const cruzou = queimaLonga >= limiar && queimaCurta >= limiar;
const nivel = cruzou && limiar >= 6 ? "chamado" : cruzou ? "tarefa" : "nenhum";
console.log(JSON.stringify({
  orcamento,
  limiar,
  queimaLonga: Number(queimaLonga.toFixed(2)),
  queimaCurta: Number(queimaCurta.toFixed(2)),
  nivel,
}));
if (nivel === "chamado") process.exit(1);
