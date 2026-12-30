# Privacidade — pix-mock

- **Telemetria de terceiros: nenhuma.** Sem analytics, pixel ou fonte
  externa rastreável na demonstração.
- **Dado local fica local.** O que a interface guarda no navegador
  (localStorage/IndexedDB, quando usa) serve só ao funcionamento no
  próprio dispositivo, com expiração e caminho de apagar/exportar na
  própria interface quando há dado do usuário.
- **Minimização:** só o campo necessário à tarefa; nada de CPF, senha
  ou dado sensível em log, URL ou armazenamento em claro.
- **Base legal e finalidade:** execução da tarefa pedida pelo usuário;
  nenhum compartilhamento com terceiros além do serviço que o próprio
  usuário configurar explicitamente.
- **Direitos:** apagar os dados locais do navegador encerra o
  tratamento local; dúvidas pelo canal do SECURITY.md.

## Sigilo após o término do tratamento (LGPD, artigo 47), 2026-12-30

O dado pessoal aqui é: URLs de webhook, descrições de cobrança e eventos guardados no SQLite local de quem testa. A obrigação de sigilo vale para
controlador, operador e qualquer pessoa interveniente que tenha acessado
esse dado, e continua depois do término do tratamento, do contrato ou
da função. Ao encerrar o uso, a relação de trabalho ou o acesso de quem
ajudava a operar: o acesso é encerrado na hora, cópias em outro aparelho,
exportação, backup e anexo são recolhidas ou apagadas com registro de
quem apagou e quando, e qualquer conservação posterior só acontece para
a finalidade autorizada que a justifique, sob as mesmas medidas de
segurança do tratamento original. Sigilo não é promessa genérica: quem
teve acesso continua obrigado mesmo sem acesso, e reutilizar o dado para
outra finalidade depois do término é tratamento novo, que exige base
legal própria.
