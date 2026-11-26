# Guia técnico, desenvolvimento e operação

Este guia reúne instruções de execução, arquitetura, módulos, configuração e operação do Ponto ERP. O arquivo `.env` e dados locais não devem ser versionados; use `.env.example` somente como modelo de configuração.

## Requisitos e execução local

- Node.js 22.12 ou superior.
- SQLite local, criado automaticamente na primeira inicialização.

```bash
npm install
cp .env.example .env
```

Para iniciar a aplicação:

```bash
npm run dev
```

O comando inicia a API e o front-end. Acesse `http://127.0.0.1:5173`; a API usa `http://127.0.0.1:3001`. Configure `OWNER_NAME`, `OWNER_EMAIL` e `OWNER_PASSWORD` no `.env` para criar a conta inicial proprietária. O arquivo padrão do banco é `data/ponto.sqlite`; `DATABASE_PATH` permite escolher outro caminho.

Também é possível criar uma conta pela tela de acesso. Cada cadastro cria uma empresa e uma conta proprietária próprias. Cadastros, alterações e exclusões operacionais são registrados em `audit_logs`; usuários com permissão podem consultar o histórico em `GET /api/audit`.

## Demonstração com dados sintéticos

Os comandos de seed são bloqueados quando `NODE_ENV=production`. O modo padrão cria três empresas isoladas com equipe, clientes, fornecedores, materiais, produtos e variações, fichas técnicas, compras recebidas, ordens de produção, envios e retornos de facção, pedidos e lançamentos financeiros.

```bash
npm run db:seed
npm run db:seed:small
npm run db:seed:large
npm run db:seed:reset
```

`db:seed` preserva empresas `seed-company-*` existentes. `db:seed:reset` remove e recria somente registros e empresas com esse prefixo; não apaga cadastros normais, inclusive o tenant `default`. A senha de demonstração é temporária e não deve ser reutilizada. `SEED_PASSWORD` pode defini-la para uma execução local. A seed imprime os logins e a senha no terminal.

É possível ajustar o volume com `SEED_COMPANIES`, `SEED_USERS_PER_COMPANY`, `SEED_CUSTOMERS_PER_COMPANY`, `SEED_SUPPLIERS_PER_COMPANY`, `SEED_PRODUCTS_PER_COMPANY`, `SEED_MATERIALS_PER_COMPANY`, `SEED_ORDERS_PER_COMPANY`, `SEED_PRODUCTION_ORDERS_PER_COMPANY`, `SEED_HISTORICAL_MONTHS` e `SEED_RANDOM_SEED`.

## Áreas e fluxos

- **Cadastros:** clientes, produtos, variações, materiais, fornecedores, funcionários e representantes.
- **Compras e estoque:** rascunho → aprovação (gera conta a pagar) → recebimento parcial ou total (entrada de estoque). O saldo começa em zero e só muda por movimentação registrada; saldo, histórico e auditoria são atualizados na mesma transação.
- **Produção:** ordens acompanham etapas configuráveis por confecção, responsáveis, prazos, apontamentos e qualidade. Reservas de matéria-prima e consumo real ficam vinculados à ordem; peças aprovadas entram no estoque de acabados.
- **Facções:** envio por tamanho/cor para costura ou acabamento → retorno parcial com quantidades aprovadas/rejeitadas → custo do serviço em contas a pagar. Uma etapa não avança enquanto houver envio aberto relacionado.
- **Vendas:** orçamento → confirmação do pedido e reserva de estoque → ordens para atender faltas → expedição parcial ou total com transportadora, rastreio e comprovante. Pedidos suportam desconto, frete, parcelas, forma de pagamento e representante.
- **Custos e rentabilidade:** compras atualizam custo médio ponderado; fichas técnicas guardam materiais e custos adicionais; vendas preservam snapshots de custo. A rentabilidade é uma estimativa gerencial, não contábil.
- **Financeiro:** pagamentos e recebimentos parciais registram método, data, usuário e trilha de auditoria. Compras, vendas e facções geram títulos financeiros idempotentes.
- **Painel e relatórios:** períodos, vendas, produção, fluxo financeiro, clientes, equipe, facções, consumo, perdas e estoques. Relatórios suportam paginação, ordenação e exportação CSV/PDF.
- **Suporte e dados:** a área da proprietária permite exportar os dados da empresa, abrir chamados e registrar solicitações de privacidade.

Rotas transacionais relevantes incluem `/api/purchases`, `/api/production-orders`, `/api/facades`, `/api/sales-orders`, `/api/inventory`, `/api/finance/:type`, `/api/customers/:id/history` e `/api/suppliers/:id/history`.

## Tenants, acesso e arquitetura

As requisições operacionais usam a empresa associada à sessão autenticada; o cliente não pode escolher o `company_id`. A API verifica permissões por perfil e área.

| Perfil | Acesso principal |
|---|---|
| Proprietária | Áreas do ERP e gestão de usuários. |
| Gerente | Operação, pedidos e relatórios. |
| Produção | Produtos, matéria-prima, produção e facções. |
| Comercial | Produtos e pedidos. |

As sessões usam cookie `HttpOnly`, expiram após 12 horas e guardam apenas um token aleatório; o banco mantém o hash do token. Senhas são derivadas com `scrypt`.

| Caminho | Responsabilidade |
|---|---|
| `src/` | Aplicação React, componentes, telas e cliente da API. |
| `shared/` | Dados de demonstração compartilhados com a API. |
| `server/application/` | Serviços de autenticação, vendas, estoque, produção e demais regras. |
| `server/domain/` | Políticas de domínio e permissões. |
| `server/http/` | Rotas e composição HTTP Express. |
| `server/infrastructure/` | SQLite, repositórios e migrações SQL. |
| `docs/` | Documentação operacional e material de referência. |

O banco atual é SQLite; PostgreSQL e Row-Level Security (RLS) não fazem parte desta implementação.

## Variáveis, credenciais e configuração segura

O `.gitignore` exclui `.env` e arquivos `.env.*`, mantendo `.env.example` como modelo. Não coloque tokens, senhas, chaves privadas, backups nem bancos com dados reais no repositório. Em hospedagem, injete os valores por variáveis de ambiente ou por um gerenciador de segredos.

Antes de aceitar assinaturas em produção, configure os dados legais e canais reais do operador:

- `SAAS_LEGAL_NAME`, `SAAS_LEGAL_CNPJ`, `SAAS_LEGAL_ADDRESS` e `SAAS_LEGAL_REPRESENTATIVE`.
- `SAAS_PRIVACY_EMAIL`, `SAAS_SUPPORT_EMAIL`, `SAAS_SUPPORT_HOURS`, `SAAS_INCIDENT_EMAIL` e `SAAS_INCIDENT_RESPONSIBLE`.
- URL pública HTTPS em `APP_BASE_URL`.
- Credenciais de cobrança e tokens administrativos fortes: `ASAAS_API_URL`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` e `PLATFORM_ADMIN_TOKEN`.
- Primeiro acesso administrativo separado em `/support`: `SUPPORT_ADMIN_EMAIL`, `SUPPORT_ADMIN_PASSWORD` (mínimo 16 caracteres) e, opcionalmente, `SUPPORT_ADMIN_NAME`.

Use as chaves de produção do Asaas somente com a URL de produção. Valide a configuração e crie o webhook autenticado antes de publicar:

```bash
npm run check:production-config
npm run billing:configure-webhook
```

Mantenha o mesmo `ASAAS_WEBHOOK_TOKEN` no servidor e no provedor. A integração deve ser validada com credenciais de sandbox antes de migrar para produção.

## Privacidade, retenção e anexos

- A exportação JSON inclui registros da empresa e anexos em Base64; CSV é gerado por tabela. Exportações são registradas em `data_export_audit`; usuários, senhas, sessões e credenciais não são exportados.
- Cancelamento ou inadimplência iniciam um prazo operacional de 60 dias para descarte/anonimização de dados vencidos. O descarte preserva os registros mínimos sujeitos a obrigação legal ou exercício regular de direitos.
- Cadastros pendentes sem pagamento vencem 60 dias após a criação. Solicitações de eliminação concluídas pelo portal `/support` executam o descarte imediatamente, respeitando obrigações de retenção.
- A rotina de retenção é executada na inicialização e periodicamente. Backups locais são rotacionados conforme `BACKUP_RETENTION_DAYS` (máximo recomendado de 14 dias).
- Arquivos enviados são armazenados no diretório de uploads; comprovantes aceitam PDF/JPEG/PNG até 5 MB.

Prazo de retenção e textos legais devem ser revisados conforme contratos, obrigações fiscais/contábeis e o papel de controlador/operador em cada tratamento. Obtenha revisão jurídica antes de contratar clientes.

## Hospedagem e backups

O Compose mantém os volumes `ponto-data` e `ponto-backups`. Configure o `.env`, publique atrás de proxy reverso com TLS e mantenha os diretórios persistentes:

```bash
docker compose up -d --build
docker compose ps
npm run db:backup
```

`/api/health` verifica a API e a conexão SQLite. O backup inclui banco e anexos, mas não substitui cópia externa nem teste periódico de restauração. Para restaurar, pare a aplicação, preserve uma cópia do volume atual e restaure banco e uploads do mesmo conjunto de backup antes de reiniciar.

## Testes e build

```bash
npm test
npm run build
```

Os testes cobrem isolamento de tenant, autenticação, estoque, compras, produção, vendas, facções, adesão a termos, estados de assinatura e webhook.

## Limites conhecidos

- Margens são estimativas gerenciais e não substituem apuração contábil ou fiscal.
- Emissão de NF-e, NFC-e e NFS-e e aplicativo móvel nativo não estão implementados.
- Fluxo de caixa projetado, autenticação de dois fatores, recuperação/verificação de e-mail e controles antiautomação para SaaS público não estão implementados.
- PDF de relatórios é gerencial, não documento fiscal.
- Cobrança integrada precisa de credenciais, webhook e configuração de produção validados antes do uso comercial.
