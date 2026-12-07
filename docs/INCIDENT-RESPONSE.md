# Resposta a incidente — pix-mock (baseline A26)

Plano curto para quando uma vulnerabilidade ou incidente for encontrado
neste repositório. O projeto é um mock local de Pix (sem dinheiro real,
sem SDK de PSP, sem dado de titular): o dano de um incidente aqui é
falsificação de simulação, não perda financeira. O plano é proporcional
a esse escopo.

## 1. Quem age

- **Mantenedor:** Manoel Victor Duarte (victorduarterabelo@gmail.com).
- Reportes chegam por GitHub Security Advisory ou pelo e-mail acima
  (ver `SECURITY.md` — resposta em até 7 dias, correção em até 30 dias).

## 2. Como conter

| Situação | Contenção imediata |
|---|---|
| Segredo commitado por engano (`X-Api-Key`, `PIX_MOCK_WEBHOOK_SECRET`) | Girar o segredo (nova variável de ambiente) e remover do histórico com `git filter-repo` + force-push via API (nunca só `git revert`); Gitleaks + push protection bloqueiam a reentrada |
| SSRF via `webhook_url` (novo bypass do bloqueio) | Corrigir o `isBlockedWebhookUrl` com teste de regressão que reproduz a URL; até o fix, orientar quem usa o mock a rodar atrás de firewall local (o mock só deveria ouvir em `127.0.0.1`) |
| Dependência vulnerável (HIGH/CRITICAL) | Travar a versão no lockfile ou subir para a corrigida; se não houver fix, registrar exceção no THREAT-MODEL (§ "Riscos aceitos") e monitorar o advisory |
| Imagem Docker adulterada / base com CVE | Rebuild com a base fixada por digest atualizada (o digest está fixado no `Dockerfile`; subir o digest após verificar no Docker Hub) e re-rodar o Trivy |
| Erro de cálculo ou de transição (pagamento/estorno errado) | Corrigir o serviço em `src/services/charges.ts` com teste de regressão que reproduz o caso; avisar na release — a simulação não é prova de pagamento real |

## 3. Prazos

- **P0 (vazamento de segredo, SSRF, RCE):** conter em até **24 h**.
- **P1 (HIGH/CRITICAL em dependência):** corrigir na próxima janela de trabalho.
- **P2 (demais):** próximo ciclo, com registro no THREAT-MODEL.

## 4. Como comunicar

- Usuários do mock: nota na release + atualização do README/THREAT-MODEL.
- Quem reportou: resposta no canal do reporte (Advisory/e-mail), com
  crédito se desejar, após a correção (divulgação coordenada — ver
  `SECURITY.md`).
- Sem dado de titular no mock, não há notificação de titular (LGPD) a
  fazer.

## 5. Como registrar

- Post-mortem curto no fim de `docs/THREAT-MODEL.md`: o que aconteceu,
  o que foi feito, o que mudou para não repetir. O CI tem que estar
  verde após a correção (A12) antes de qualquer declaração de resolvido.
