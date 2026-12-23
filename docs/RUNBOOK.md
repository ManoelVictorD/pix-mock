# Runbook de operação: pix-mock

Superfície: mock local de Pix auto-hospedado, Docker ou `npm start` na porta 3000, com cobrança, BR Code, webhook assinado com retry e DLQ e cenários determinísticos. Sem conta em PSP e sem dinheiro real. Saúde em `GET /v1/health`; painel em `/panel/` e OpenAPI em `/openapi.json`.

Este runbook é o procedimento de incidente deste projeto (ESP-20,
observabilidade e incidente), derivado do README, dos workflows, de
`docs/SLO.md`, de `docs/ROLLBACK.md` e da resposta a incidente do
próprio repositório. O objetivo de disponibilidade e o orçamento de
erro estão em `docs/SLO.md`. Canário A49: nunca acessar.

## Sintomas e primeiros sinais

- Serviço não sobe ou `/v1/health` sem responder.
- Cobranca criada sem BR Code válido, pagamento simulado sem webhook ou webhook sem assinatura conferível.
- Chave de API recusada, retry em loop ou DLQ crescendo sem motivo.

## Onde olhar: logs, métricas e health

- Saúde: `GET /v1/health` e o log de boot, que mostra a chave gerada quando ela não foi fixada no ambiente.
- Actions: `ci.yml`, `fuzz.yml`, `mutation.yml` semanal e `secret-scan.yml`. Não há Pages nem uptime público: é ferramenta local.
- Local: `npm test`, `npm run test:coverage` e os testes de webhook e SSRF em `tests/`.
- Alerta nunca fecha por silêncio: só fecha com a recuperação
  verificada ao vivo, do mesmo jeito que quem usa veria.

## Diagnóstico passo a passo

1. Confira `/v1/health` e se a chave usada e a do boot ou a fixada em `PIX_MOCK_API_KEY`.
2. Reproduza o fluxo cobrança, pagamento e webhook com o cenário determinístico e confira a assinatura HMAC do corpo.
3. Se o webhook falha, isole destino, retry e DLQ sem desligar a trava anti-SSRF.
4. Registre versão, rota, cenário e sintoma exato, sem chave nem segredo no registro.

## Mitigação

- Instância quebrada: volte para a última imagem ou commit bom, mantendo o volume de dados.
- Assinatura ou BR Code errado: corrija, adicione regressão e registre no `CHANGELOG.md`.
- Nunca aponte o mock para PSP ou dinheiro real para depurar: ele é simulador local.
- Contenha antes de corrigir a causa: serviço de pé com a última
  versão boa vale mais que diagnóstico rápido com o serviço fora.

## Rollback

O procedimento completo está em `docs/ROLLBACK.md`. Resumo de
incidente: identifique a última release ou tag boa, restaure o
artefato dela sem tocar dado de usuário, verifique a superfície ao
vivo e a suíte verde, e só entao investigue a versão quebrada fora
do ar. Rollback não é correção: a causa volta como item rastreado
com teste de regressão antes de republicar.

## Alerta por taxa de queima do orçamento de erro

O orçamento de erro mensal é o de `docs/SLO.md`. Taxa de queima de
14,4x em janela de 1 h com confirmação de 5 min é página imediata:
o orçamento do mês acaba em cerca de 2 dias nesse ritmo. Taxa de
6x em janela de 6 h com confirmação de 30 min é alerta no mesmo
dia: o orçamento acaba em cerca de 5 dias. Queima lenta abaixo
disso entra como item rastreado com dono e prazo, nunca como ruído
ignorado.

## Escalação

Mantenedor Manoel Victor Duarte. Dúvida por issue com template; segurança pelo contato em `SECURITY.md`, nunca issue pública com detalhe explorável.

## Pós-incidente

Registre linha do tempo, causa raiz, impacto e a correção com teste
de regressão que reprova sem ela. Atualize `CHANGELOG.md` quando o
comportamento publicado mudou e este runbook quando o procedimento
aprendido for diferente do escrito. Feche só com a recuperação
verificada ao vivo e a suíte verde no HEAD final.
