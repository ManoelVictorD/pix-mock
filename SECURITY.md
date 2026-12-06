# Política de segurança — pix-mock

## O que é este projeto

O pix-mock é um **simulador local** de Pix para testes de integração. Ele **não
processa pagamentos reais** e não se conecta a nenhum PSP ou banco.

## Como reportar uma vulnerabilidade

Se você encontrar uma falha de segurança, **não abra uma issue pública**.

Envie um e-mail para **victorduarterabelo@gmail.com** com o assunto
`[pix-mock] Vulnerabilidade de segurança`, descrevendo:

- o que acontece e como reproduzir (passo a passo);
- o impacto que você estima;
- se quiser, uma sugestão de correção.

Você receberá uma resposta em até **7 dias**. Vulnerabilidades confirmadas são
corrigidas e divulgadas por meio de um advisory no GitHub, com crédito a quem
reportou (se desejar).

## O que este projeto protege (e o que não protege)

- A chave de API (`X-Api-Key`) e o segredo de webhook (`PIX_MOCK_WEBHOOK_SECRET`)
  **nunca** devem ser commitados. O `.env.example` traz as chaves vazias e o
  `.gitignore` exclui o `.env`.
- O mock **nunca** deve ser exposto na internet sem autenticação: ele existe
  para rodar em `localhost` durante o desenvolvimento. Se for expor, coloque-o
  atrás de um proxy com TLS e autenticação, e fixe `PIX_MOCK_API_KEY` e
  `PIX_MOCK_WEBHOOK_SECRET` por variáveis de ambiente.
- O segredo de webhook é um segredo compartilhado entre o mock e o receptor:
  trate-o como uma senha. Se vazar, gire-o (troque a variável de ambiente e
  reinicie o mock).
- Os dados do mock (cobranças, eventos, DLQ) vivem num SQLite local e podem
  conter URLs de webhook e descrições de cobrança: não compartilhe o arquivo
  `pix-mock.db`.

## Dependências e CI

- O Dependabot mantém dependências e GitHub Actions atualizadas.
- O CI roda `npm audit`, Trivy (imagem Docker) e Gitleaks (histórico completo).
