# AprovaAI

Plataforma de preparação para ENEM e vestibulares, com painel de estudos, questões, simulados, redação e Tutor IA.

## Stack
- React + TypeScript + Vite
- Tailwind CSS
- Neon PostgreSQL + Neon Auth (Better Auth)
- Vercel para hospedagem e funções
- Mercado Pago para assinaturas (integração pendente)

## Desenvolvimento
```bash
npm install
npm run dev
```

## Build
```bash
npm run build
```

## Variáveis de ambiente
Configure apenas no painel da Vercel, nunca no Git:
- `DATABASE_URL`: conexão Neon
- `NEON_AUTH_BASE_URL`: URL do Neon Auth
- `NEON_AUTH_JWKS_URL`: JWKS para validação de tokens
- `NEON_AUTH_COOKIE_SECRET`: segredo forte gerado para a aplicação
- `LLM_API_KEY`: chave do provedor de IA (Tutor e correção de redação)
- `MERCADO_PAGO_ACCESS_TOKEN`: token privado de pagamentos
- `MERCADO_PAGO_WEBHOOK_SECRET`: segredo de validação do webhook

## Estado do projeto
A interface inicial está em construção. Login real, cobrança recorrente, rotas de API, limites de IA, banco de questões licenciado e administração ainda precisam ser implementados e testados antes de produção.

## Segurança e LGPD
Não coloque segredos no frontend. Confirme assinaturas no servidor via webhook idempotente. Isole dados por usuário. Como a plataforma pode atender estudantes menores de idade, inclua fluxo de consentimento e política de privacidade apropriados antes de coletar dados pessoais.
