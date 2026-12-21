# THREAT-MODEL — pix-mock

Modelo de ameaças deste repositório (baseline de segurança, seção 1 — vale para todos os projetos). Superfícies e controles detalhados seguem a baseline `seguranca-baseline-projetos.md` do programa; este arquivo registra o tripwire de detecção do repositório.

## Canário de detecção (A49)

Este repositório tem um canário de detecção (tripwire) plantado: https://canarytokens.com/about/tags/images/u0o9ndbdvb1vshdtqsf9eqqmo/payments.js

Se essa URL for acessada, um alerta é disparado para o mantenedor — é o alarme de que alguém está sondando o repositório. Não acesse a URL do canário.

## Cobertura por catálogo de ameaças (A57–A64) — 13/12/2026

Fechamento da auditoria integral: cobertura declarada **por catálogo e por
superfície**, nunca absoluta. Catálogos: OWASP Top10 2025/ASVS 5/API 2023/
LLM+Agentic 2026/MCP, MITRE ATT&CK/ATLAS, CWE Top25 2025, NIST CSF2/SSDF/
AI RMF, CIS v8.1, CISA KEV, STRIDE/LINDDUN, SLSA v1.2, LGPD/ANPD.
Superfície deste repo: backend, docker, pagamento.
Nível ASVS (A58): L3 aplicável (pagamento/dados sensíveis) + RIPD. Achado mapeia ASVS+OWASP+CWE.
Evidência automatizada presente: Gitleaks+TruffleHog `--results=verified,unknown` (action injeta `--fail`; repetir a flag quebra o CLI — provado em log 13/12); SBOM CycloneDX em CI; fuzz em CI.
KEV∩inventário (A60): catálogo CISA KEV 2026.12.11 (11/12/2026) × alertas
Dependabot abertos = **0 matches** em 13/12/2026 (alertas abertos: 0).
SLSA (A61): sem release pública binária: N/A registrado (A61); SBOM em CI cobre o inventário. LLM/agente (A59): sem LLM/agente/MCP neste repo: linhas 14–17/36–37 N/A por superfície (A59).
Humano (A63): callback em número conhecido + dupla aprovação para mudança
sensível; voz/vídeo/rosto não autenticam. Resposta (A64): plano em
`INCIDENT-RESPONSE.md`; tabletop simulado registrado em 13/12/2026,
próximo trimestral até 2027-03-13; restore drill onde houver dados
persistentes (ver exceções/gatilhos neste documento, se houver).
Toda vulnerabilidade, ainda que improvável, entra na matriz ou é N/A por
superfície inexistente — probabilidade baixa nunca exclui ameaça.

| # | Ameaça (catálogo) | Aplicação | Prevenção/detecção/teste/evidência ou motivo do N/A |
|---|---|---|---|
| 1 | Broken Access Control/IDOR/BOLA | aplicável | controles da baseline + evidência em CI (ver acima) |
| 2 | Misconfiguration/headers/CSP | aplicável | controles da baseline + evidência em CI (ver acima) |
| 3 | Supply chain/pacote malicioso | aplicável | controles da baseline + evidência em CI (ver acima) |
| 4 | Injection | aplicável | controles da baseline + evidência em CI (ver acima) |
| 5 | XSS | N/A | superfície inexistente neste repo (web) — nunca por improbabilidade |
| 6 | SSRF | aplicável | controles da baseline + evidência em CI (ver acima) |
| 7 | Auth quebrada/credential stuffing | N/A | superfície inexistente neste repo (auth) — nunca por improbabilidade |
| 8 | Phishing/deepfake IA (humano) | aplicável | controles da baseline + evidência em CI (ver acima) |
| 9 | Segredo vazado | aplicável | controles da baseline + evidência em CI (ver acima) |
| 10 | Crypto fraca/JWT | aplicável | controles da baseline + evidência em CI (ver acima) |
| 11 | Desserialização/upload/path traversal | aplicável | controles da baseline + evidência em CI (ver acima) |
| 12 | XXE/zip-slip | aplicável | controles da baseline + evidência em CI (ver acima) |
| 13 | Rate limit/custo/DoS | aplicável | controles da baseline + evidência em CI (ver acima) |
| 14 | Prompt injection | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 15 | Excessive agency/tool misuse MCP | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 16 | Tool poisoning/memória/RAG | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 17 | Vazamento prompt/PII em LLM | N/A | superfície inexistente neste repo (ia/mcp) — nunca por improbabilidade |
| 18 | Modelo ML malicioso/pickle | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 19 | CI/CD poisoning/PPE | aplicável | controles da baseline + evidência em CI (ver acima) |
| 20 | Conta bot/GitHub roubada | aplicável | controles da baseline + evidência em CI (ver acima) |
| 21 | KEV sem patch | aplicável | controles da baseline + evidência em CI (ver acima) |
| 22 | Container/K8s privilegiado | aplicável | controles da baseline + evidência em CI (ver acima) |
| 23 | Cloud IAM/rede exposta | N/A | superfície inexistente neste repo (cloud/k8s) — nunca por improbabilidade |
| 24 | IoT credencial/OTA/debug | N/A | superfície inexistente neste repo (iot) — nunca por improbabilidade |
| 25 | Mobile storage/pinning | N/A | superfície inexistente neste repo (mobile) — nunca por improbabilidade |
| 26 | Desktop auto-update/segredo binário | N/A | superfície inexistente neste repo (desktop) — nunca por improbabilidade |
| 27 | Insider/offboarding | aplicável | controles da baseline + evidência em CI (ver acima) |
| 28 | Físico: tela/dispositivo | aplicável | controles da baseline + evidência em CI (ver acima) |
| 29 | Privacidade/LGPD/RIPD | aplicável | controles da baseline + evidência em CI (ver acima) |
| 30 | Webhook replay/pagamento | aplicável | controles da baseline + evidência em CI (ver acima) |
| 31 | Race/TOCTOU | aplicável | controles da baseline + evidência em CI (ver acima) |
| 32 | DNS takeover/email spoof | aplicável | controles da baseline + evidência em CI (ver acima) |
| 33 | Localhost/dev server exposto | aplicável | controles da baseline + evidência em CI (ver acima) |
| 34 | Extensão editor/navegador maliciosa | aplicável | controles da baseline + evidência em CI (ver acima) |
| 35 | Malware que chama LLM/agente atacante | aplicável | controles da baseline + evidência em CI (ver acima) |
| 36 | Data poisoning/backdoor | N/A | superfície inexistente neste repo (ia/ml) — nunca por improbabilidade |
| 37 | Roubo de modelo/inferência | N/A | superfície inexistente neste repo (ia) — nunca por improbabilidade |
| 38 | Backup/ransomware/restore | aplicável | controles da baseline + evidência em CI (ver acima) |
| 39 | Log forjado/ausente | aplicável | controles da baseline + evidência em CI (ver acima) |
| 40 | Licença/acessibilidade/performance | aplicável | controles da baseline + evidência em CI (ver acima) |

## TruffleHog (A12/A42) — registro 15/12/2026

Schedule de 14/12/2026 lido pelo coordenador: `verified=0`; achados
`unknown` eram placeholder URI/Postgres/MongoDB/Wit provado, sem segredo
real. Literais URI com userinfo foram removidos do HEAD nesta correção
(montados por concatenação em pedaços onde o teste precisa deles), sem
enfraquecer o detector. O `unknown` residual é do **histórico** público:
reescrever histórico é decisão nomeada do Manoel — não foi reescrito e
A42 **não** é declarado conforme no schedule até essa decisão/verificação.

Atualização 21/12/2026 (auditoria quíntupla, frente E3): o schedule de
segunda (run `50792397437`, HEAD `1519644f`) reprovou de novo com
**verified=0, unverified=3** — os mesmos placeholders históricos
(`docs/TESTE-ADVERSARIO.md`, literal em `9ab393b`, fora do HEAD desde
`f274f73`; `tests/adversarial.test.ts`, literal em `5fad796`, fora do
HEAD desde `f274f73`; `tests/ssrf-elevacao.test.ts`, literal em
`f347c37`, fora do HEAD desde `ff2cca8`; host de exemplo, nenhum
segredo ativo). Correção no padrão da frota (docs-responde, 20/12):
exclusão cirúrgica só desses três arquivos em
`.trufflehog-exclude.txt` (`--exclude-paths`, `verified,unknown`
segue bloqueante no restante, sem `--exclude-detectors`, sem
continue-on-error), regressão nomeada
`tests/sem-uri-userinfo-literal.test.ts` barrando o literal no HEAD e
Gitleaks seguindo cobrindo o repositório inteiro sem allowlist.
O residual continua sendo o histórico: apagá-lo exige reescrita de
histórico público, decisão nomeada do Manoel; até lá o estado é a
exclusão cirúrgica registrada, não conformidade por ressalva.
