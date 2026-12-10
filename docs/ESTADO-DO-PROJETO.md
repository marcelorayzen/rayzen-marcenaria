# Estado verificável e retomada

**Revisão de direção em 9 de novembro de 2026.** Este documento separa evidências do que ainda é plano para que uma nova sessão possa retomar o projeto sem promover suposições a fatos.

## Auditoria e direção vigente — 9/11/2026

Esta seção prevalece sobre os registros históricos abaixo que ainda descrevem a etapa anterior à conexão remota. O usuário relatou sucesso de login, sincronização explícita e download. Isso não comprova recuperação em outro dispositivo, isolamento integral ou fabricação. A última rodada registrada na conversa aprovou 64 testes; qualquer nova execução deve registrar seu próprio resultado.

Inspeção atual do código: o chat usa expressões regulares, sem provedor de IA; `.skt.json` é JSON, não plano de corte. “Novo projeto” agora preserva os projetos anteriores em um catálogo local e cada projeto usa chaves próprias para revisões e fila de sincronização. A fila reserva um UUID remoto antes da primeira chamada, propaga o vínculo às novas revisões e trata associação já existente em retentativas; isso foi provado somente por testes locais com cliente simulado, não por RLS remoto. As limitações remanescentes devem ser corrigidas, não promovidas a capacidades completas.

Direção confirmada: projeto/ambiente → móveis paramétricos → peças/ferragens → plano de corte para serra/esquadrejadeira → etiquetas/montagem, com IA contextual ao longo do fluxo. A oficina quer reduzir o trabalho manual do aplicativo de corte atual. “SKT” não foi solicitação de uma extensão de arquivo própria. Prioridades e critérios atualizados estão no backlog, incluindo E7. O plano operacional detalhado fica em `.local/PLANO-CONCLUSAO-PRODUTO.md`.

Próximo trabalho: ensaiar o vínculo local/remoto e o isolamento com as duas contas existentes, completar recuperação em outro dispositivo e continuar o plano de corte a partir dos contratos já introduzidos. Os demais cadastros não bloqueiam desenvolvimento. Plano de corte e IA fazem parte da primeira versão operacional. A limpeza local no logout continua requisito pendente, não comportamento demonstrado.

## Assistente Claude — 10/12/2026 (código e testes locais; nada aplicado no remoto nem publicado)

Decisões do usuário nesta data:
- o Claude fica disponível só para quem fez login com perfil interno;
- ele tem duas funções: ler fotos e propor medidas, observações e pendências, e um chat que propõe alterações de largura, altura, profundidade e espessura do balcão;
- a chamada roda numa Cloudflare Pages Function;
- a política de dados é "mínimo seguro".

O que foi entregue:
- **Contratos e testes.**
  - `src/counterChatProposal.ts` traz o parse estrito e a aplicação só do que foi aceito, validada por `validateCounter`.
  - `src/assistantRequest.ts` valida o pedido. Fotos sem consentimento recebem o código `consent-required`; o limite é de 6 fotos e 4 MB em base64 cada, só JPEG, PNG ou WebP.
  - `src/assistantSchemas.ts` traz os schemas compatíveis com structured outputs.
- **Function.**
  - O núcleo é `functions/_lib/assistantHandler.ts`, que segue esta ordem: token Bearer → `auth.getUser` → `is_internal_user` → contrato → limite mensal → provedor → parse estrito da saída.
  - O adaptador `anthropicProvider.ts` usa o modelo `claude-opus-5-5` com effort `medium`, structured output e fallback do servidor `default`.
  - O Supabase é acessado sempre com o JWT do próprio usuário. Nenhuma chave `service_role` é usada.
- **Banco.** A migration `20261210100000_ai_usage_events.sql` cria um log append-only que guarda só quem chamou, modelo, tokens, custo estimado, status, número de fotos e consentimento. Nunca guarda conteúdo. Também cria a RPC `ai_usage_month_total()`, usada no limite mensal (`AI_MONTHLY_LIMIT_USD`; sem valor ou com 0, o assistente fica fechado).
- **Interface.**
  - O chat usa o Claude quando há login; sem login, volta ao parser local.
  - O painel "Ler fotos do levantamento" exige o checkbox de consentimento do cliente. Cada item tem Aceitar/Rejeitar, e o que for aceito cria uma revisão nova.
  - As fotos citadas passam a ser `evidence` do snapshot e acompanham as revisões seguintes.
  - O assistente fica bloqueado quando há rascunho não salvo ou quando a revisão já foi aprovada ou liberada.
- **Verificação local.**
  - `npm.cmd run check`: 51 arquivos, 217 testes e build.
  - pgTAP local: 70/70, sendo 10 novos.
  - `wrangler pages dev` com Supabase local:
    - sem token → 401;
    - token falso → 401;
    - usuário sem perfil → 403;
    - com perfil e sem chave → 503 `not-configured`;
    - foto sem consentimento → 403.
  - O bundle do navegador não contém o SDK nem a chave.
  - A chamada real ao Claude **não** foi exercitada, porque não há chave configurada.
- **Pendências humanas:**
  - criar a chave na Anthropic e cadastrá-la como segredo do Pages;
  - definir `AI_MONTHLY_LIMIT_USD`;
  - aplicar a migration no remoto;
  - publicar;
  - provisionar os perfis reais da equipe.

## Estado confirmado

Incremento após `413345b` em 10/11/2026 (somente código e testes locais; nada aplicado no remoto):

- **Correção de conflito falso:** revisão e checklist comparavam o `jsonb` remoto com `JSON.stringify`, mas o Postgres não preserva a ordem das chaves; uma retentativa real seria marcada como conflito. `src/canonicalJson.ts` compara por conteúdo. O teste de retentativa agora emula a reordenação e falha com a comparação antiga.
- **Peças por revisão:** `src/revisionParts.ts` deriva as peças do snapshot pelo motor determinístico e `src/supabasePartsSync.ts` grava a tabela `parts` existente em um único insert, aceitando retentativa idêntica e retornando conflito para conjunto diferente. Recusa códigos repetidos entre móveis (regra de codificação para vários móveis não definida) e medidas que `numeric(10,2)` arredondaria. A sincronização da revisão salva passa a incluir as peças; uma revisão já sincronizada pode reenviar apenas as peças.
- **Recuperação em outro dispositivo:** `src/supabaseProjectRecovery.ts` lista projetos visíveis pela RLS e carrega revisões validadas (recusa o conjunto inteiro se um snapshot for inválido ou inconsistente). `src/remoteRecoveryMerge.ts` mescla com a cópia local: anexa revisões remotas, preserva revisões apenas locais, recusa histórico não contínuo, vínculo com outro projeto remoto ou revisão divergente. Substituir a cópia local exige confirmação explícita. A interface tem "Recuperar projetos remotos" e "Abrir neste dispositivo". Ainda não houve teste humano em outro dispositivo.
- **RLS exercitada localmente:** o volume Docker local corrompido desde 8/11 foi recriado com autorização; as cinco migrations aplicaram num banco local limpo e `supabase/tests/rls_project_sync.test.sql` passou 33/33 em `npx supabase test db` (127.0.0.1). Cobre dono (marceneiro+representante), membro interno ausente, representante, cliente e anônimo: criação idempotente de projeto/membro/revisão, peças, catálogo e checklist; isolamento de leitura e escrita; revisões e peças imutáveis; peças congeladas após aprovação comercial; liberação restrita ao marceneiro membro e condicionada à aprovação; token de compartilhamento inválido. Identidades são simuladas por `request.jwt.claims`; isto **não** prova a RLS no remoto nem com contas reais, e Storage não foi coberto.
- **Acesso da equipe (decidido e implementado localmente):** a lacuna em que ninguém podia adicionar membros foi resolvida pela migration `20261110230000_marceneiro_reads_all_and_representative_members.sql`: representante membro adiciona membros internos; todo marceneiro lê todos os projetos, mas só grava e libera onde participa. O pgTAP local passou 41/41 após recriar o banco local, e a execução anterior sem a migration falhou nas 9 asserções novas. Em 11/11/2026 a migration foi aplicada no remoto com aprovação explícita (`upToDate: true`) e a interface foi publicada no deployment `a21a4610`. Ainda não houve ensaio com as contas reais da equipe.
- **Liberação técnica (11/11/2026, local):** aprovação comercial e liberação ligadas à revisão remota exata, com justificativa obrigatória para itens abertos imposta também no servidor (`20261111090000_release_requires_justification.sql`). pgTAP local: 57/57 nos dois arquivos; `npm.cmd run check`: 46 arquivos, 171 testes e build. Migration ainda não aplicada no remoto.
- **Peças de vários móveis:** códigos com prefixo por móvel (`M1-BC-01`, `M2-BC-01`); um único móvel mantém `BC-01`.

Incremento em 10/11/2026: o catálogo local de cada projeto aceita fabricante e especificações explícitas no formato `chave=valor`, rejeitando linhas inválidas ou chaves repetidas. Peças complementares podem selecionar um item ativo do catálogo; o vínculo é preservado no plano, nas etiquetas, no relatório e no CSV. Essa rastreabilidade continua local e não prova sincronização remota ou liberação de fabricação.

Incremento adicional em 10/11/2026: o backup local versionado passou a carregar opcionalmente os itens do catálogo e a restauração grava revisões e catálogo juntos. Backups anteriores sem `catalogItems` continuam aceitos; o conteúdo ainda permanece no dispositivo e não substitui sincronização remota ou backup operacional.

Encerramento da sessão em 10/11/2026: migrations `20261110160000_catalog_and_readiness.sql` e `20261110162000_catalog_local_identity.sql` estão aplicadas no Supabase remoto e o dry-run confirmou `upToDate: true`. O catálogo possui sincronização e recuperação explícitas por `local_id`; o checklist sincroniza por `revision_id` e recusa conflito sem sobrescrever. A produção está no deployment `06c5f0c0.rayzen-marcenaria.pages.dev`, com domínio e preview em HTTP 200. A última verificação local executou 38 arquivos e 136 testes, além do build; isso não prova RLS com todas as identidades, recuperação humana em outro dispositivo ou liberação técnica.

Atualização de 11/11/2026 (passo 4): a migration `20261111090000_release_requires_justification.sql` está aplicada no remoto e o commit `e28b4a8` (aprovação comercial e liberação técnica por revisão exata, com justificativa obrigatória para itens abertos) está em produção no deployment `fe954221`. Decisão: o "projetista" é o representante; o cliente confirma por contrato, WhatsApp ou e-mail fora do sistema e o representante registra a evidência. O acesso próprio do cliente por Phone Auth foi adiado. Os canais "contrato" e "e-mail" foram adicionados em código e na migration `20261111140000_approval_channels_contract_email.sql`, aplicada no remoto e publicada no deployment `3e46a478` (commit `a904b1b`). IA: o agente local foi descartado; serão usados provedores externos (Claude/GPT) por adaptador intercambiável. Aprovação e liberação com contas reais ainda não foram ensaiadas (T6).

Incremento em 9/11/2026: contratos `compositePanel.ts` para camadas, bordas e operações, e `cuttingPlan.ts` para validar chapa, largura de corte, refilos e compatibilidade das peças. A distribuição preliminar em faixas com afastamento da serra e múltiplas chapas está integrada à interface para a revisão salva, com configuração de refilo/veio e estratégia preferida persistidas localmente por projeto. Em listas heterogêneas, a escolha manual da estratégia agora é independente por material/espessura; trocar de projeto recarrega sua própria configuração. O motor audita limites, IDs, afastamento da serra, área e sequência antes de aceitar a geometria e compara três estratégias determinísticas por chapas, desperdício e operações; o operador pode aceitar a recomendação ou escolher outra alternativa auditada. `cuttingPlanReport.ts` confere as quantidades e projeta um relatório rastreado por projeto/revisão para impressão ou PDF do navegador; `cuttingLabels.ts` deriva uma etiqueta rastreável para cada peça posicionada; `cuttingPlanExport.ts` valida e exporta pacote JSON e etiquetas CSV; `browserCuttingPlanArchive.ts` preserva pacotes preliminares locais por revisão. O navegador também mantém um catálogo de projetos locais, permite alternar entre eles e isola revisões e filas de sincronização por projeto. Ainda não há persistência remota recuperável em outro dispositivo, arquivo de corte canônico/sincronizado, formato de etiqueta validado, ótimo global ou validação na esquadrejadeira; não equivale a plano liberado.

Regra de oficina confirmada em 9/11/2026: refilar os lados, adotar as bordas limpas como referência zero e então executar faixas/peças com 3 mm de serra; não remover nova borda de cada peça. A operação foi adicionada ao contrato/sequência, e as cotas visuais passaram de vermelho para tom neutro para não parecerem cortes.

O motor `groupedCuttingPlan.ts` separa listas heterogêneas por material e espessura antes de calcular, com testes para 15 mm, 6 mm, acabamento distinto e rejeição de IDs repetidos entre grupos. A interface apresenta comparação, mapas, listas e etiquetas por grupo; `groupedCuttingPlanExport.ts` valida um pacote único multi-grupo, e o arquivo local aceita formatos individual/agrupado. `compositeDoor15x6.ts` registra a regra confirmada de porta com camadas 15 mm e 6 mm nas mesmas dimensões, formando 21 mm; uma única entrada gera as duas peças vinculadas e as separa por material/espessura no corte. A colagem Tekbond, a aplicação de fita 22 mm e a cava são operações tipadas que seguem no relatório, etiqueta, JSON e CSV: colagem fica definida, fita depende dos lados escolhidos e cava permanece pendente de geometria. Editar qualquer camada atualiza a composição inteira e remover elimina o par. Peças retangulares simples continuam aceitando uma peça calculada como base e origem manual automática.

Validação humana relatada em 9/11/2026: o usuário confirmou que impressão e download funcionaram na versão publicada. Uma captura posterior mostrou que as primeiras cotas estavam sobrepostas e com setas desproporcionais; o código foi corrigido para manter resumo geral fora da chapa e cotas finas somente nas peças. Em nova conferência, a peça complementar não foi salva porque o exemplo visual de origem parecia preenchido, embora fosse apenas `placeholder`; sem item salvo, o botão Editar não poderia aparecer. O fluxo foi corrigido para origem automática, mensagens em português, reaproveitamento dos dados calculados e confirmação explícita após salvar. Essa correção ainda precisa de nova conferência no navegador autenticado e não valida etiqueta física, conteúdo em outro dispositivo ou execução do corte.

| Área | Estado | Evidência e limite |
| --- | --- | --- |
| Motor do balcão | Implementado e testado localmente | Calcula laterais, tampo e base para o caso MDF de 18 mm; não representa outros módulos nem valida fabricação real. |
| Interface | Implementada, com projetos e rascunhos persistidos apenas no navegador | Editor React/Vite com catálogo local, criação e reabertura de projetos sem apagar os anteriores, prévia 3D, CSV, proposta controlada de largura, medidas e observações com contexto/confiança, pendências rastreáveis que podem ser concluídas por uma nova medida, interferências físicas com medida-fonte, parede em elevação 2D e balcão posicionado por coordenadas explícitas, especificações por projeto, histórico/restauração como nova revisão, login por e-mail/senha, contexto de papéis e botão de sincronização explícita da revisão salva. Quando o Supabase está configurado, a área de trabalho fica oculta sem sessão/perfil autenticados. A elevação mostra extrapolação de limite e quando um ponto de interferência cai dentro do retângulo do balcão, mas não calcula colisões dimensionais, recuos ou folgas. Falhas e conflitos de sincronização ficam explícitos; o rascunho local pode ser apagado explicitamente. |
| Contrato de domínio | Implementado localmente e parcialmente usado pela interface; ainda sem banco | `src/projectDomain.ts` define o schema v1 para registros do primeiro fluxo, incluindo paredes rastreáveis, associação opcional de uma interferência à parede e posicionamento explícito do balcão. `src/wallElevation.ts` projeta somente posições/dimensões registradas, sinaliza itens fora dos limites e aponta pontos de interferência no retângulo do móvel sem inferir adaptação. `src/projectSpecifications.ts` define especificações rastreáveis por projeto e propostas auditáveis, `src/projectRepository.ts` prova revisões imutáveis em memória, `src/dataUseConsent.ts` registra consentimento versionado e `src/counterChangeProposal.ts` valida/pré-visualiza uma alteração de dimensão; não criam persistência remota nem regras construtivas. |
| Qualidade local | Verificada em 9/11/2026 | `npm.cmd run check`: 32 arquivos, 122 testes aprovados e build concluído; `git diff --check`: aprovado. A pipeline também confere whitespace do commit e a configuração pública do Supabase recusa credenciais privilegiadas conhecidas. Impressão e download anteriores foram confirmados pelo usuário; a composição automática 15+6 ainda não foi retestada por uma pessoa no navegador autenticado. Isto não prova impressão física/etiquetas, operação, autenticação ou RLS. |
| Supabase | Fundação, acesso do cliente e múltiplos papéis aplicados; RLS exercitada só localmente (33/33 pgTAP em 10/11/2026, ver incremento acima) | Migrations iniciais, cliente/consentimento e `20261109090000_profile_multiple_roles.sql` aplicadas no projeto remoto. Em 8/11/2026, a tentativa de reset local não deixou o Postgres local disponível porque a imagem `supabase/postgres:17.11.0.018` não foi criada pelo Docker; portanto RLS ainda não foi exercitada com identidades reais. O adaptador remoto exige sessão/perfil provisionados. |
| Hosting | Produção estática publicada | Cloudflare Pages, deployment `4933ba22.rayzen-marcenaria.pages.dev` do commit `e53bbb5`; o deployment e `marcenaria.rayzen.com.br` responderam HTTPS 200 em 10/11/2026. O ApprovalGate `e82430dd-f62b-434e-8190-004b982f357a` foi aprovado antes da publicação. O bundle servido contém as operações da porta 15+6 no relatório, etiquetas, JSON e CSV. Isso ainda precisa de validação humana autenticada e não prova impressão física, RLS remoto, recuperação em outro dispositivo, sequência operacional na máquina, ótimo global ou fabricação. |

## Bloqueios conscientes antes de persistência

1. **Modelo de domínio A1:** há um contrato local inicial para proveniência de medidas, evidências, pendências, interferências e paredes, com uso parcial na interface; a migration ainda não define de forma versionada ambientes, móveis, peças calculadas e propostas descritos no backlog, nem há persistência remota.
2. **Provisionamento de identidade:** o login interno por e-mail/senha já tem painel no app; a equipe confirmada é Kevin (marceneiro), Moises (marceneiro e representante), Marcelo (marceneiro) e Tais (representante). Um perfil de representante de teste já foi provisionado; faltam os usuários reais e os testes de permissões por papel.
3. **RLS demonstrada:** é necessário testar ao menos cliente, representante, marceneiro, membro sem privilégio e visitante anônimo: isolamento entre projetos, upload/download privado, convite por telefone, aprovação comercial e liberação técnica.
4. **Dados e retenção:** o levantamento offline em rascunho local foi decidido; após sincronização bem-sucedida, sair da conta apaga a cópia local. Ainda faltam retenção, backup/restauração, segurança do dispositivo, tipos e limites de arquivo e o caminho para dados reais. Política de IA decidida em 10/12/2026 ("mínimo seguro"): fotos só vão ao Claude com o consentimento do cliente confirmado na tela, nada além da auditoria de uso fica guardado no servidor e há um limite de custo mensal. A retenção do lado do provedor segue os termos da API da Anthropic.

## Próxima fatia recomendada

Começar por **A1 + a decisão de provisionamento de identidade**, sem conectar a interface ao banco ainda:

1. Converter entidades e estados do primeiro fluxo em tipos/schemas versionados, com origem e confiança explícitas (`informado`, `observado`, `estimado`, `medido`).
2. Especificar o contrato de criação de usuário/perfil, a autoridade que pode atribuir `representante` ou `marceneiro` e o acesso do cliente limitado ao seu projeto.
3. Definir o comportamento de captura/sincronização para uso em campo no celular ou notebook e criar fixtures desidentificadas e testes de banco/RLS para o contrato escolhido.
4. Só depois alterar a migration em uma nova migration revisada e validar localmente; aplicar no remoto requer autorização explícita.

Não iniciar integração de IA externa, importação CAD/CSV, compartilhamento de cliente ou liberação de produção nesta fatia.

## Fila local de sincronizacao

`src/draftSyncQueue.ts` valida snapshots antes de enfileirar e conserva estados `pending`, `syncing`, `synced`, `failed` e `conflict`, incluindo tentativas e referencias remotas quando um adaptador futuro confirmar o envio. Esta fila ainda nao envia dados ao Supabase; identidade, RLS e o adaptador remoto permanecem pendentes.

Última verificação desta fatia: `npm.cmd test` aprovou 17 arquivos e 61 testes; `npm.cmd run build` foi concluído.

O adaptador `src/supabaseDraftSync.ts` implementa a ordem autenticacao → perfil → projeto/membro → revisão e retorna bloqueio explícito sem sessão/perfil, conflito para conteúdo divergente e sucesso somente após confirmação remota. A migration de cliente/consentimento foi aplicada no projeto remoto em 9/11/2026; RLS e provisionamento ainda precisam de testes com identidades reais.

## Backup local

O histórico permite baixar todas as revisões locais em JSON. Um arquivo escolhido pode ser validado no navegador antes de a ação de restauração aparecer. Restaurar exige confirmação explícita e substitui somente o rascunho local deste demonstrador; não envia dados ao Supabase nem à produção.

## Como retomar

1. Conferir `git status -sb` e ler este documento, `AGENTS.md` e o backlog.
2. Executar `npm.cmd run check` e `git diff --check`.
3. Escolher uma única unidade de trabalho com aceite verificável. Atualizar testes e documentação no mesmo change set.
4. Registrar evidência adicional somente após executá-la; deploy, banco remoto e uso humano permanecem evidências distintas.

Para notas que não devem entrar no repositório público, usar `.local/SESSION_HANDOFF.md` como modelo local.
