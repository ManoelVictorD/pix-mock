# ADR 0001 — Registro de decisões de arquitetura

Status: aceito (2026-12-18, elevação ESP-02).

## Contexto
Mock local de Pix — cobrança, BR Code, webhook assinado com retry e DLQ, cenários determinísticos. Sem conta em PSP, sem dinheiro real. evolui com auditorias recorrentes de especialistas
(ESP-01–21). Decisão relevante sem registro vira retrabalho e regressão.

## Decisão
Toda decisão estrutural (fronteira de módulo, dependência, formato de
dado, controle de segurança, superfície pública) ganha um ADR numerado
nesta pasta, com contexto, decisão, alternativas e consequência.
Núcleo de regra de negócio fica puro e testável; borda (UI, rede, disco)
depende do núcleo, nunca o contrário (fitness conferida nos testes).

## Consequência
Histórico auditável; revisão de arquitetura compara código × ADR.
