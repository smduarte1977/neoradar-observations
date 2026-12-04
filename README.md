# NeoRadar Systems · Cartões de Observação (OBS Card)

Módulo de cartões de observação de segurança, irmão do sistema de chamados de manutenção (polaris-maintenance-logbook).
Site estático (HTML + JavaScript em módulos, sem build), no mesmo projeto Supabase da manutenção, com tabelas próprias `obs_*`.
Não altera nenhuma tabela `logbook_*`, `waste_*` ou de emissões: usa `logbook_units` e `access_list` apenas para leitura.

## O que faz

- **Abertura** (celular ou computador): 12 campos na ordem fixa (data, observador, empresa, local, tipo, descrição, risco,
  ação imediata, sugestão, ação tomada, classificação do risco, fotos). Campos 1 a 6 obrigatórios. Pode ser enviado antes
  da classificação. Protocolo único (`OBS-AAAA-NNNN`) na confirmação.
- **Sem conexão, nada se perde**: o preenchimento fica guardado no aparelho (IndexedDB). A nova tentativa usa o mesmo
  `client_id`, então o cartão não duplica. Cada foto tem caminho fixo e mostra "Enviada", "Falha no envio" ou "Ainda não enviada".
- **Fluxo**: Aberto → Em análise → Em tratativa → Aguardando verificação → Encerrado. O QSMS analisa, classifica (categoria
  ou matriz probabilidade × severidade) e atribui ações (responsável, prazo, status). O responsável registra a execução e
  anexa evidências (separadas das fotos da observação). Quem tem permissão verifica e encerra. Reabrir exige justificativa.
  Boa prática pode ser encerrada sem ação corretiva.
- **Listas**: Meus cartões / Cartões da unidade, busca por protocolo ou descrição, filtros (período, empresa, local, tipo,
  risco, responsável, status e campos criados), exportação Excel filtrada (cartões e ações), PDF por cartão.
- **Indicadores**: cartões e ações contados separadamente, ações vencidas.
- **Configurar campos e colunas** (administrador, sem código): criar campos (texto curto/longo, número, data, lista única ou
  múltipla, sim/não, usuário, arquivo/foto), categoria, opções, obrigatoriedade por etapa e por tipo, permissão de leitura
  e edição por perfil, onde aparece (abertura, tratativa, tabela, filtros, exportação), ordem da tabela independente do
  formulário, prévia antes de publicar, renomear e desativar preservando o histórico.

## Perfis

| Login central | Perfil no OBS Card | Pode |
|---|---|---|
| ver | Observador | abrir cartões, ver os próprios, executar ações atribuídas a ele |
| editar | QSMS | ver a unidade, analisar, classificar, atribuir ações, encerrar e reabrir |
| administrar | Administrador | tudo do QSMS + configurar campos, listas e matriz de risco |

Todas as gravações passam por funções `SECURITY DEFINER` (`obs_*`) que conferem o perfil. A tabela `obs_cards` não tem
leitura direta: a leitura passa por `obs_cards_query` / `obs_card_get`, que aplicam a visibilidade e removem campos que o
perfil não pode ler. Fotos no bucket privado `obs-fotos` (`<unidade>/<cartão>/<foto>`), com a mesma regra.

## Arquivos

- `supabase/migrations/` — tabelas, regras de acesso, funções e configuração inicial.
- `js/obs-rules.js` — regras puras (ordem dos campos, obrigatórios, filtros, indicadores, permissões dos botões).
- `js/outbox.js` — rascunho e fila de envio no aparelho, envio idempotente.
- `js/pages/` — telas: `novo`, `lista`, `cartao`, `painel`, `acoes`, `config`.
- `js/i18n-obs.js` — textos em português, inglês, norueguês e espanhol.

## Testes

```sh
npm test                                          # regras (node --test, sem dependências)
PGHOST=... PGPORT=... tests/sql/run.sh            # fluxo completo no Postgres local (migrações reais)
PGHOST=... PGPORT=... NODE_PATH=<pg e playwright> tests/e2e/run.sh   # telas no navegador (celular e computador)
```

O teste das telas sobe `tests/e2e/server.mjs`, que serve o site e imita o mínimo do Supabase sobre o Postgres local.
As capturas ficam em `tests/e2e/telas/` (fora do git).

## Publicação

Vercel, como site estático (`vercel.json` já traz a política de segurança e libera a câmera para o próprio site).
O acesso vem do login central (módulo `obs-card`).
