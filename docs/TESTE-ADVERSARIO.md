# Teste adversário — pix-mock (A21)

> Executado em 2026-12-07, antes do push da correção da baseline v2.3,
> como suíte automatizada em `tests/adversarial.test.ts` (61 vetores).
> Nenhum vetor burlou uma defesa sem correção — os 61 passam. Dois
> achados reais foram corrigidos na mesma passada (regra 23), antes do
> push — ver "Falhas encontradas".

## Superfície

API Fastify de mock de Pix: cobrança, BR Code, simulação de pagamento/
estorno, webhooks assinados (HMAC) com retry e DLQ. Autenticação por
`X-Api-Key` em tudo sob `/v1` (exceto `/health`). Não há dinheiro real,
não há SDK de PSP — é simulação local (B31 N/A).

## Vetores tentados e resultado

| # | Vetor | Alvo | Resultado |
|---|---|---|---|
| 1–4 | Sem chave, chave errada, chave na query string, chave vazia/com espaço | auth | ✅ BLOQUEADO — 401 em todos |
| 5 | `/health` sem chave | auth | ✅ CORRETO — público por desenho |
| 6–11 | `amount_cents` zero, negativo, float, string, acima do teto, ausente | `POST /v1/charges` | ✅ BLOQUEADO — 400 |
| 12–16 | expiração 59s / 31 dias, descrição com 201 caracteres, webhook `ftp://`, webhook `javascript:` | `POST /v1/charges` | ✅ BLOQUEADO — 400 |
| 17 | Descrição com `<script>alert(1)</script>` | `POST /v1/charges` | ✅ BLOQUEADO (como execução) — volta como dado em JSON (`application/json`), nunca como HTML |
| 18 | Campos desconhecidos (`status: "paid"`, `paid_amount_cents: 999999`) | `POST /v1/charges` | ✅ BLOQUEADO — Zod descarta; a cobrança nasce `pending` com 0 pago |
| 19 | `__proto__` no corpo | parser JSON | ⚠️ ENCONTRADO E CORRIGIDO — o parser rejeitava com erro genérico `internal_error`; agora devolve `validation_error` 400. O `Object.prototype` nunca foi poluído |
| 20 | JSON malformado; corpo array | `POST /v1/charges` | ✅ BLOQUEADO — 400 |
| 21 | Payload acima de 256 KB | `POST /v1/charges` | ✅ BLOQUEADO — 413 (`bodyLimit`) |
| 22–33 | SSRF disfarçado: 169.254.169.254 em decimal, hex, IPv6 mapeado, `0.0.0.0/8`, com `userinfo` (`user:pass@…`, `exemplo.com@…`) | `isBlockedWebhookUrl` + `POST /v1/charges` | ✅ BLOQUEADO — 400 na API; `localhost` segue permitido por desenho |
| 34 | URI http com userinfo `169.254.169.254:80@exemplo.com` (montada por concatenação no teste) | `isBlockedWebhookUrl` | ✅ CORRETO — o host real é `exemplo.com` (o IP é userinfo); não bloqueado |
| 35–40 | Pagar duas vezes; pagar acima do valor; pagar parcial + estornar parcial; estornar acima do pago; estornar pendente; expirar paga; pagar expirada | ciclo de vida | ✅ BLOQUEADO — 409/400 conforme a transição; parcial vira `partially_refunded` |
| 41 | pay/refund/expire/GET de cobrança inexistente | rotas | ✅ BLOQUEADO — 404 |
| 42–43 | SQL injection no id (`' OR '1'='1`) e no `charge_id` dos eventos | SQLite | ✅ BLOQUEADO — prepared statements; 404 / lista vazia |
| 44 | id com 65 caracteres; id com `../` | rotas | ✅ BLOQUEADO — 400 / 404 |
| 45–51 | `limit` 0/101/−1/abc, `status` inválido, `limit` 501 nos eventos | listagens | ✅ BLOQUEADO — 400 |
| 52 | retry de webhook com id `abc` / inexistente | `/v1/webhooks/retry/:id` | ✅ BLOQUEADO — 400 / 404 |
| 53–60 | BR Code com valor zero/negativo/float, txid com hífen/espaço/26 caracteres, chave Pix vazia/78 caracteres | `buildBrCode` | ✅ BLOQUEADO — lança erro |
| 61 | Payload com dígito do valor trocado | `validateBrCode` | ✅ BLOQUEADO — CRC16 inválido |
| 62 | Payload sem o campo 54; payload truncado | `validateBrCode`/`parseBrCode` | ✅ BLOQUEADO — inválido / lança erro |
| 63 | Nome/cidade que viram vazio após normalização | `normalizeBrCodeText` | ✅ BLOQUEADO — lança erro |
| 64 | Nome com acento | `buildBrCode` | ✅ CORRETO — normalizado para ASCII, CRC válido |
| 65 | 310 requisições com chaves falsas diferentes | rate limit | ⚠️ ENCONTRADO E CORRIGIDO — girar a chave burlava o limite (nenhum 429); agora o limite geral é por IP |

## Falhas encontradas durante o teste (todas corrigidas antes do push)

1. **Rate limit burlável por rotação de chave (vetor 65)** — o limite
   geral era indexado pela `X-Api-Key` apresentada, então cada chave
   falsa ganhava um balde novo e o flood passava sem 429 (só 401s
   baratos). Corrigido: o limite geral é indexado pelo IP
   (`src/server.ts`). O limite de criação de cobrança (60/min) segue
   por chave — ele só é alcançado com chave válida.
2. **Erro genérico no JSON inválido (vetor 19)** — o parser seguro do
   Fastify já rejeitava `__proto__` (nunca houve poluição), mas o
   handler de erros devolvia `internal_error` 400. Corrigido: o código
   `FST_ERR_CTP_INVALID_JSON_BODY` agora devolve `validation_error`
   400 (`src/server.ts`).

## Risco residual conhecido

- **localhost e RFC1918 permitidos no webhook por desenho:** o mock
  existe para POSTar em receivers locais do desenvolvedor. Quem roda o
  mock numa rede compartilhada deve restringir o acesso à porta 3000
  (o `X-Api-Key` é o controle principal).
- **Sem `Idempotency-Key`:** replay de `POST /v1/charges` cria outra
  cobrança — aceito por desenho (mock, sem dinheiro real); ver
  THREAT-MODEL, seção "Resiliência".

## Como reproduzir

```bash
npm test   # inclui tests/adversarial.test.ts (61 vetores)
```
