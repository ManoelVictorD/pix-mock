# Auditoria especializada — pix-mock

Data: 17/12/2026. HEAD auditado: `698a4446c5c1bd55b710cca905cfbb06e3d8f8e9`.
Método: captura Playwright desktop 1440/tablet 768/mobile 390 olhada com
rubrica (sobreposição, fora de card, corte, overflow, colisão de rótulo,
vazio/carregando preso, data fora de pt-BR), percurso exercido, axe-core
WCAG 2.1 AA injetado, folha de contato comparativa do lote e assinatura de
layout (semelhança máxima do lote 0,143, abaixo do limiar 0,80).
Evidência fora do repositório: `hidden_files/auditoria-especializada-2026-12-17-0530/evidencia/pix-mock/`
(antes/depois nos três tamanhos) e folha de contato do lote.
Defeitos encontrados e corrigidos nesta passada: sem X-Api-Key a tabela ficava presa em Carregando… — estado inicial e de erro agora orientam informar a chave, regressão em tests/auditoria-especializada.test.ts.
InnerHTML auditado por grep e leitura: nenhuma ocorrência insegura.

| Auditor | Veredito | Evidência |
|---|---|---|
| AUD-01 | PASSA | arquétipo terminal escuro operacional de cobrança Pix com DLQ; folha de contato olhada, semelhança máxima 0,143 < 0,80, diferença não é só paleta |
| AUD-02 | PASSA | screenshots desktop/tablet/mobile olhados antes e depois, overflowX 0 nos três, sem sobreposição/corte/fora de card após correções |
| AUD-03 | PASSA | percurso exercido: Criar cobrança sem chave exibe orientação, foco Tab no campo da chave, estados vazio de eventos/DLQ conferidos; estados vazio/erro conferidos |
| AUD-04 | PASSA | axe WCAG 2.1 AA: 0 violações; peso do painel 12,4 KB |
| AUD-05 | PASSA | console zero no uso real após correções, innerHTML inseguro 0, suíte 195 antes → 196 depois (vitest) |
| AUD-06 | PASSA | auth por X-Api-Key, SSRF testado (tests/ssrf*.test.ts), validação zod, determinismo de cenários |
| AUD-07 | PASSA | criar cobrança→BR Code→simular pagamento/estorno→webhook/DLQ na suíte api/webhook/determinism |
| AUD-08 | PASSA | referência→decisão→evidência: docs/architecture.md BR Code EMV+QR/webhook assinado retry+DLQ → painel operacional; README mock sem PSP → aviso nenhum Pix real; suíte SSRF → webhook só destino válido |
| AUD-09 | NÃO PASSA | aguardando cético independente (outro agente re-audita do zero; sem autoaprovação) |
