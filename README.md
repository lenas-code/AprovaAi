# AprovaAI

Plataforma brasileira de preparação para ENEM e vestibulares.

## Stack
- React 18 + TypeScript + Vite
- Tailwind CSS + Lucide
- Neon PostgreSQL 17
- Neon Auth (Managed Better Auth) com SDK React
- Vercel como destino de hospedagem e funções
- Mercado Pago e provedor de IA: integração ainda não habilitada

## Desenvolvimento
```bash
npm install
cp .env.example .env.local
npm run dev
```

## Build e tipos
```bash
npm run typecheck
npm run build
```

## Neon
O projeto usa o banco Neon existente. As migrations ficam em `database/migrations`.
A migration `0002_study_simulation_lessons_roles.sql` foi aplicada ao banco e adiciona:
- planos de estudo;
- respostas persistidas de simulados;
- aulas e conteúdos;
- papéis de aplicação (student/admin);
- índices para consultas por usuário.

**Compatibilidade do banco existente:** as tabelas originais utilizam IDs BIGINT e identificadores de usuário TEXT. As migrations novas preservam esse modelo para não quebrar dados e relacionamentos existentes; a migração global para UUID exige um plano próprio de migração e validação.

## Autenticação
Neon Auth já está habilitado no projeto, com e-mail/senha, verificação de e-mail por código e Google OAuth compartilhado para desenvolvimento/pré-produção. O frontend possui cliente Neon Auth e o formulário de login chama o serviço real.

Para produção:
- configure `VITE_NEON_AUTH_URL` no ambiente da Vercel;
- cadastre credenciais OAuth próprias do Google;
- adicione o domínio de produção aos trusted origins do Neon Auth;
- configure SMTP próprio e teste cadastro, verificação, recuperação de senha, login, logout e persistência da sessão.

O Google OAuth compartilhado do Neon é apenas para desenvolvimento/pré-produção, não para produção.

## Variáveis de ambiente
Configure segredos somente no ambiente server-side da Vercel. Nunca exponha chaves privadas em variáveis `VITE_*`.

- `VITE_NEON_AUTH_URL`: URL pública do Neon Auth usada pelo browser.
- `DATABASE_URL`: conexão Neon, somente server-side.
- `LLM_API_KEY`: chave privada do provedor de IA (Tutor e correção de redação).
- `MERCADO_PAGO_ACCESS_TOKEN` e `MERCADO_PAGO_WEBHOOK_SECRET`: somente server-side.

## Estado de implementação
A base visual, a infraestrutura Neon e os fluxos de autenticação estão conectados. A rota `GET /api/student/dashboard` valida o JWT do Neon Auth com JWKS e issuer no servidor, deriva o `user_id` exclusivamente do `sub` validado e consulta métricas, desempenho por área, tarefas, redações e simulados filtrados por esse usuário. O frontend carrega os indicadores do banco por essa API; estados sem registros são apresentados como vazios, sem inventar resultados.

O fluxo inicial de questões também está conectado: `GET /api/student/questions` lista questões publicadas e filtros sem revelar gabarito/explicação; `POST /api/student/answer` valida a alternativa no servidor e grava `question_attempts` usando o usuário do JWT. A interface permite filtrar por área, assunto, dificuldade e texto, responder e ver a explicação após o envio. O painel consome as tentativas gravadas para atualizar os indicadores. O catálogo possui questões autorais publicadas; questões históricas oficiais só serão incorporadas quando houver autorização/licença e conferência de gabarito.\n\nAinda pendem: gerenciamento/administração do banco de questões, APIs de escrita para tarefas/redações, Tutor IA, correção de redação, Mercado Pago, painel administrativo, testes automatizados e validação de produção.

Não há questões oficiais fictícias incluídas. Conteúdo real deverá ser próprio ou licenciado.

## Segurança e LGPD
- Nunca confie em `user_id` enviado pelo browser; derive a identidade da sessão validada no servidor.
- Não exponha segredos no frontend.
- A rota do painel exige Bearer JWT válido e filtra cada consulta pelo `sub` validado; não aceita `user_id` do cliente.
- Amplie a mesma regra de autorização para todas as futuras rotas de leitura e escrita.
- Atribuição de admin deve ser restrita ao backend e auditada.
- Antes de receber estudantes reais, implemente controles adequados de privacidade, consentimento e proteção de menores, além de revisão jurídica da LGPD.


### Banco de questões e vestibulares

- Catálogo de instituições: ENEM, FUVEST, UNICAMP, UNESP, UERJ e PUC.
- Metadados por questão: instituição/estilo, ano, fase, número, tipo de conteúdo, área, assunto e dificuldade.
- Filtros de instituição, ano, área, assunto, dificuldade e texto; paginação por `limit` e `offset` na API.
- Questões autorais com quatro alternativas, gabarito e resolução comentada.
- O gabarito e a explicação não são enviados no carregamento inicial; a correção acontece no servidor após o envio.
- Referências aos portais oficiais para consultar provas, editais e gabaritos. Questões de provas protegidas não são copiadas sem autorização/licença.

A base Neon foi ampliada com 24 questões autorais novas (4 por estilo: ENEM, FUVEST, UNICAMP, UNESP, UERJ e PUC), além das 4 questões autorais de demonstração que já existiam, totalizando 28 questões publicadas e 13 tópicos adicionais. As questões estão marcadas como autorais e não devem ser apresentadas como itens oficiais de exames anteriores.

Migration: `database/migrations/0003_exam_catalog.sql`.
