# Arquitetura — pix-mock

Método em 4 passos (system-design-primer): contexto, containers, componentes
e decisões (ADRs).

## 1. Contexto

**Quem usa:** o desenvolvedor brasileiro que precisa testar a integração com
Pix (criar cobrança, receber webhook de pagamento, tratar estorno) sem criar
conta em sandbox de PSP, sem esperar aprovação e sem dinheiro — nem de mentira
alheio.

**O que o sistema faz:** simula o ciclo de vida de uma cobrança Pix
(criação → pagamento → estorno / vencimento), gera o BR Code (payload EMV +
QR), entrega webhooks assinados com retry + DLQ e registra tudo num log de
eventos append-only. Tudo determinístico a partir de um seed.

**O que o sistema NÃO faz:** não processa Pix real, não fala com PSP ou
banco, não guarda dinheiro, não tem multi-tenant nem autenticação além de
chave de API.

## 2. Containers

```
┌─────────────────────────┐      POST /v1/charges, simulações
│ Cliente (app do dev /   │ ───────────────────────────────┐
│ testes / navegador)     │      GET /panel/ (painel web)  │
└─────────────────────────┘                                ▼
                                            ┌──────────────────────────┐
                                            │ Fastify (Node 20 + TS)   │
                                            │  · rotas + Zod           │
                                            │  · serviço Pix (BR Code) │
                                            │  · serviço Webhook       │
                                            │  · serviço Eventos       │
                                            │  · painel estático       │
                                            └──────────┬───────────────┘
                                                       │ SQL (prepared
                                                       │ statements)
                                            ┌──────────▼───────────────┐
                                            │ SQLite (better-sqlite3)  │
                                            │ charges / events /       │
                                            │ webhooks / dlq           │
                                            └──────────────────────────┘
                                                       │ POST assinado
                                                       ▼
                                            ┌──────────────────────────┐
                                            │ Webhook do cliente       │
                                            │ (URL por cobrança)       │
                                            └──────────────────────────┘
```

Um único processo, um único arquivo de banco. `docker compose up` sobe tudo.

## 3. Componentes

| Componente | Arquivo | Responsabilidade |
|---|---|---|
| BR Code | `src/brcode.ts` | TLV + CRC16-CCITT + builder/validador do payload Pix. Puro, sem I/O — o mais testado do projeto. |
| Config | `src/config.ts` | Env vars com falha fechada; gera chave de API e segredo de webhook no primeiro boot quando não fixados. |
| Banco | `src/db.ts` | SQLite + migrações inline; prepared statements em tudo; eventos append-only. |
| Esquemas | `src/schemas.ts` | Zod v4 — fonte única de validação, tipos e OpenAPI. |
| Cobranças | `src/services/charges.ts` | Máquina de estados `pending → paid → refunded/partially_refunded`, `pending → expired`. Emite eventos e dispara webhooks. |
| Webhooks | `src/services/webhooks.ts` + `src/services/dispatcher.ts` | HMAC-SHA256 (assinatura/verificação) + entrega assíncrona com retry (backoff 1s/5s/25s) e DLQ. |
| Rotas | `src/routes/api.ts` | REST v1 + QR PNG/SVG + eventos + DLQ + reenvio manual. |
| Servidor | `src/server.ts` | Fastify v5 + `fastify-type-provider-zod` + `@fastify/swagger` (OpenAPI 3.1 gerado dos esquemas Zod) + auth `X-Api-Key` + rate limit + painel estático. |
| Determinismo | `src/seed.ts` | txid = `PM` + SHA-256(seed:contador) — mesmo seed, mesmos txids/BR Codes/eventos. |
| Painel | `src/panel/` | HTML + JS vanilla, sem build: criar cobrança, ver QR, simular pagamento/estorno, ver eventos e DLQ, reenviar webhook. |

### Fluxo de uma cobrança

```
POST /v1/charges
  → valida (Zod) → gera txid (seed) → monta BR Code (TLV + CRC16)
  → persiste (pending) → evento charge.created → webhook charge.created*
  → 201 { id, brcode, qr_png_url, status, expires_at }

POST /v1/charges/:id/simulate-pay
  → pending → paid → evento charge.paid → webhook charge.paid*

POST /v1/charges/:id/simulate-refund {amount_cents?}
  → paid → partially_refunded | refunded → evento → webhook*

POST /v1/charges/:id/expire → pending → expired → evento → webhook*

* só quando a cobrança tem webhook_url. A entrega é assíncrona e nunca
  bloqueia a resposta da API. 2xx = entregue; senão retry 3x → DLQ.
```

### Modelo de dados (SQLite)

- `charges`: id (txid, PK), amount_cents, paid_amount_cents,
  refunded_amount_cents, description, status, brcode, webhook_url,
  created_at, expires_at, paid_at. Dinheiro em centavos inteiros.
- `events`: id, charge_id (FK), type, payload (JSON), created_at.
  **Append-only** — sem UPDATE nem DELETE.
- `webhooks`: id, charge_id (FK), url, event_type, payload, signature,
  attempts, status (`pending`/`delivered`/`dead`), last_error,
  next_retry_at, created_at, updated_at.
- `dlq`: id, webhook_id (FK), charge_id, event_type, payload, failed_at,
  reason.

## 4. Decisões (ADRs)

### ADR-1 — SQLite em vez de Postgres
Um arquivo, zero config, determinístico com seed. A v1 é um mock local de
desenvolvimento; Postgres seria infra sem benefício. Se um dia houver
multi-tenant, a camada `db.ts` isola a troca.

### ADR-2 — BR Code construído em casa, sem lib de Pix
O payload é TLV + CRC16 — poucas linhas, e o CRC foi validado contra vetores
conhecidos do manual do BCB. Uma lib externa esconderia o detalhe que o
projeto existe para ensinar/testar. O QR (imagem) usa a lib `qrcode`, que só
renderiza o payload.

### ADR-3 — OpenAPI gerado a partir dos esquemas Zod
`fastify-type-provider-zod` + `@fastify/swagger` com `jsonSchemaTransform`:
um esquema Zod é validação + tipo + documentação. O teste de contrato
verifica que toda rota existe no `/openapi.json`.

### ADR-4 — Webhook assíncrono com retry em memória + persistido
A entrega é registrada no SQLite (dura reinício) e o agendamento usa
`setTimeout`. Simples e suficiente para um mock local; uma fila durável
(Redis/BullMQ) seria overkill na v1. O estado da entrega sempre pode ser
reconstruído a partir do banco.

### ADR-5 — txid determinístico por seed, não aleatório
Testes reproduzíveis exigem os mesmos txids a cada boot. O txid deriva de
SHA-256(seed:contador), não de `Math.random()`. Em produção real isso seria
inadequado (previsível); aqui é o comportamento documentado do mock.

### ADR-6 — Chave de API gerada no boot, não fixa em código
Sem chave no repositório. Em dev, o servidor gera e imprime a chave uma vez;
em uso contínuo, fixe `PIX_MOCK_API_KEY` no ambiente.

## Próximos passos / Roadmap (v2 e além)

- **v2 — PSP real (opcional):** modo "pass-through" que, além de simular,
  pode encaminhar a cobrança para um PSP (Asaas, AbacatePay) quando
  configurado — sem quebrar o modo mock.
- **v2 — Pix automático / dinâmico:** QR dinâmico com `location` (campo 26,
  subcampo 25) apontando para o próprio mock.
- **v2 — Autenticação:** chaves por cliente + escopos, em vez de uma chave
  global.
- **v2 — Fila durável:** trocar os `setTimeout` por uma fila persistida
  (ex.: BullMQ + Redis) para retries sobreviverem a reinícios sem perda.
- **v2 — Multi-tenant:** isolar cobranças/eventos por tenant.
- **v2 — Boleto/cartão:** outros meios simulados no mesmo ciclo de vida.
- **v2 — Métricas:** endpoint `/metrics` (Prometheus) com entregas,
  latência e tamanho da DLQ.
- **v2 — Painel:** filtros, busca por txid e exportação de eventos.
