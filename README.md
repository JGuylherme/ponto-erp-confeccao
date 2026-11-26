<div align="center">

# PONTO

### Gestão feita para o ritmo da confecção

Do primeiro insumo ao pedido expedido: produtos, produção, facções, vendas e financeiro em um só lugar.

**Um ERP para conectar o chão de fábrica à operação comercial — com os dados de cada confecção isolados por empresa.**

[Conheça os módulos](#o-que-da-para-gerir) · [Veja as telas](#uma-amostra-do-sistema) · [Execute a demonstração](#experimente-localmente)

</div>

---

## Uma amostra do sistema

As telas abaixo foram capturadas no próprio ERP usando dados sintéticos de demonstração.

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/dashboard.png" alt="Painel com indicadores de pedidos e produção" width="100%">
      <p align="center"><strong>Visão geral</strong><br>Pedidos, produção e indicadores da operação.</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/pedidos.png" alt="Painel de pedidos e valores em aberto" width="100%">
      <p align="center"><strong>Pedidos e vendas</strong><br>Orçamentos, pedidos e acompanhamento comercial.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/producao.png" alt="Painel de ordens de produção em andamento" width="100%">
      <p align="center"><strong>Produção</strong><br>Ordens, etapas e quantidade planejada.</p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/faccoes.png" alt="Acompanhamento de envios e retornos de facções" width="100%">
      <p align="center"><strong>Facções</strong><br>Envios, retornos, peças e custo do serviço.</p>
    </td>
  </tr>
</table>

## O que dá para gerir

| Área | Na rotina |
|---|---|
| **Produtos e custos** | Modelos, tamanhos, cores, fichas técnicas, materiais e custos planejados. |
| **Estoque e compras** | Entradas rastreáveis, custo médio, fornecedores, compras e alertas de reposição. |
| **Produção** | Ordens por etapa, equipe responsável, consumo de materiais, qualidade e peças concluídas. |
| **Facções** | Envio para costura ou acabamento, retorno parcial, aprovação/rejeição e custo do serviço. |
| **Vendas** | Orçamentos, pedidos, representantes, parcelas, expedição e acompanhamento de recebimentos. |
| **Financeiro e relatórios** | Contas a pagar e receber, pagamentos parciais, indicadores e exportação de relatórios. |
| **Equipe** | Perfis de acesso para proprietária, gerente, produção e comercial. |

### Um fluxo conectado

**Compra de matéria-prima → estoque → ficha técnica → ordem de produção → facção e qualidade → produto acabado → pedido → expedição e financeiro.**

Os registros operacionais são vinculados à empresa da sessão. A API aplica o escopo do tenant no servidor; a interface não escolhe o `company_id`. O projeto inclui testes de isolamento entre empresas.

## Experimente localmente

Requer **Node.js 22.12 ou superior**.

```bash
npm install
cp .env.example .env
npm run db:seed:reset
npm run dev
```

Abra `http://127.0.0.1:5173`. A seed cria três confecções de demonstração com cadastros, produtos, compras, estoque, ordens, pedidos e dados financeiros. Os logins e a senha temporária são impressos no terminal durante a execução da seed. Use essas contas somente em ambiente local de demonstração.

Para criar uma conta própria, configure `OWNER_NAME`, `OWNER_EMAIL` e `OWNER_PASSWORD` no `.env` antes de iniciar. Consulte o [guia técnico](docs/guia-tecnico.md) para comandos, configuração e cuidados de produção.

## Tecnologias

**React · Vite · Tailwind CSS · Node.js · Express · SQLite**

O sistema usa sessões em cookie `HttpOnly`, deriva hashes de senha com `scrypt` e aplica migrações versionadas no banco.

## Documentação

- [Guia técnico, desenvolvimento e operação](docs/guia-tecnico.md)
- [Oferta comercial de referência](docs/oferta-comercial.md)

> **Antes de publicar:** configure as credenciais e dados legais no ambiente de execução, valide a integração de cobrança e revise os requisitos de hospedagem, privacidade e retenção descritos no guia técnico. Não use contas ou senhas de demonstração em produção.
