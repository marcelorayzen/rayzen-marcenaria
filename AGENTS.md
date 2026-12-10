# Contrato de trabalho do repositório

## Escopo atual

Este repositório entrega um app de marcenaria com balcão paramétrico. O motor em `src/furnitureEngine.ts` é a fonte determinística; a UI em `src/App.tsx` guarda rascunhos no navegador e sincroniza explicitamente com o Supabase quando há login e perfil interno. O assistente Claude (`functions/`, Cloudflare Pages Functions) só propõe operações tipadas, uma pessoa aceita cada uma e o motor valida. Estar publicado não equivale a liberação de fabricação.

## Antes de alterar

1. Ler `docs/ESTADO-DO-PROJETO.md`, `docs/BACKLOG-DESENVOLVIMENTO.md` e o documento do módulo afetado.
2. Preservar a diferença entre decisão aprovada, código, teste automatizado, validação humana, deploy e uso operacional.
3. Não inventar regras de marcenaria, medidas, materiais, dados de cliente ou critérios de liberação. Registrar a lacuna e pedir a definição necessária.
4. Para uma mudança de domínio, começar por um contrato tipado e testes determinísticos antes de modificar a tela.

## Segurança e operações

- Nunca ler, imprimir, versionar ou pedir que sejam colados valores de `.env.local`, tokens, senhas, chaves `service_role` ou credenciais Cloudflare/Supabase.
- Não executar `supabase:push`, reset remoto, deploy Cloudflare, rollback, alteração de DNS, publicação externa ou qualquer ação sobre dados reais sem aprovação humana explícita para aquele alvo.
- A UI já usa o Supabase com RLS. Perfis só são criados por ação humana, porque não há policy de insert em `profiles`/`profile_roles`. Toda mudança de acesso exige teste pgTAP local antes de ir para o remoto.
- O assistente de IA só usa o JWT do usuário e a chave publishable; nunca use `service_role` em `functions/`. A chave `ANTHROPIC_API_KEY` só existe como segredo do Pages ou em `.dev.vars`, que é ignorado; não a leia nem a imprima. A IA nunca aplica nada sozinha: toda operação nova precisa de contrato tipado, parse estrito, aceite humano e teste.
- Manter notas operacionais, evidências e handoffs em `.local/`, que é deliberadamente ignorado pelo Git. Documentação pública deve distinguir fatos verificados de planos.

## Verificação mínima

Executar `npm.cmd run check` e `git diff --check`. Quando o banco mudar, rodar também `npx supabase test db`, só no local.

No Windows, preferir `npm.cmd` se a política de execução bloquear `npm.ps1`. Testes e build comprovam somente o código local; validar navegador, banco, permissões e deploy de forma separada quando aplicável.
