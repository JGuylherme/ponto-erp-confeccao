import { useEffect, useState } from "react";
import {
  ArrowRight,
  Boxes,
  ChartNoAxesCombined,
  Layers3,
  Package,
  ShoppingBag,
} from "lucide-react";
import { stockState } from "../../domain/production.js";
import { MetricCard } from "../../components/ui/MetricCard.jsx";
import { StatusPill } from "../../components/ui/StatusPill.jsx";
import { api } from "../../lib/api-client.js";

const money = (amount) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    amount,
  );
const date = (value) =>
  new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" })
    .format(new Date(`${value}T12:00:00`))
    .replace(" de ", " ");

export function Dashboard({ data, onNavigate }) {
  const today=new Date();const localDate=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const [from,setFrom]=useState(localDate(new Date(today.getFullYear(),today.getMonth(),1)));
  const [to,setTo]=useState(localDate(today));const [analytics,setAnalytics]=useState(null);
  useEffect(()=>{api(`/dashboard/analytics?from=${from}&to=${to}`).then(({item})=>setAnalytics(item)).catch(()=>setAnalytics(null));},[from,to]);
  const underMinimum = data.materials.filter(
    (item) => stockState(item.quantity, item.minimum) !== "ok",
  );
  const pieces = Number(analytics?.production?.pending ?? data.production.reduce((sum, lot) => sum + Number(lot.quantity), 0));

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Visão geral</h1>
          <p className="page-description">Pedidos, produção e estoque.</p>
        </div>
        <div className="dashboard-period"><label className="form-field"><span>De</span><input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="form-field"><span>Até</span><input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></div><button
          className="button button-primary"
          onClick={() => onNavigate("production")}
        >
          Ordens de produção
        </button>
      </section>

      <section className="metric-grid" aria-label="Indicadores da confecção">
        <MetricCard
          title="Pedidos em aberto"
          value={data.activeOrders}
          note={`${data.waitingProduction} aguardando produção`}
          icon={ShoppingBag}
          tone="yellow"
        />
        <MetricCard
          title="Peças em produção"
          value={pieces.toLocaleString("pt-BR")}
          note={`${analytics?.production?.orders ?? data.production.length} ordens abertas`}
          icon={Layers3}
          tone="peach"
        />
        <MetricCard
          title="Insumos para repor"
          value={data.lowStock}
          note="Abaixo do estoque mínimo"
          icon={Boxes}
          tone="blue"
        />
        <MetricCard
          title="Vendas no mês"
          value={money(analytics?.sales?.revenue??data.revenue)}
          note={analytics?`Margem gerencial estimada: ${money(analytics.sales.estimatedMargin)}`:"Margem gerencial estimada"}
          icon={ChartNoAxesCombined}
          tone="lilac"
        />
        <MetricCard
          title="Contas a pagar"
          value={money(data.payableBalance)}
          note={`${data.overdueFinancial} vencidas`}
          icon={ChartNoAxesCombined}
          tone="green"
        />
        <MetricCard
          title="Contas a receber"
          value={money(data.receivableBalance)}
          note="Saldo dos lançamentos financeiros"
          icon={ShoppingBag}
          tone="peach"
        />
      </section>

      {analytics&&<section className="dashboard-analytics"><article className="panel analytics-chart"><div className="panel-heading"><div><h2>Vendas no período</h2><p>Faturamento líquido de descontos e com frete rateado</p></div><b>{money(analytics.sales.revenue)}</b></div><div className="analytics-bars">{analytics.trend.map(item=>{const max=Math.max(...analytics.trend.map(x=>x.revenue),1);return <div className="analytics-bar-row" key={item.period}><span>{item.period.slice(5)}</span><i><b style={{width:`${Math.max(3,item.revenue/max*100)}%`}}/></i><strong>{money(item.revenue)}</strong></div>})}{!analytics.trend.length&&<p className="empty-state">Não há vendas no período selecionado.</p>}</div><small>Ticket médio: {money(analytics.sales.averageTicket)} · margem estimada: {money(analytics.sales.estimatedMargin)}</small></article><article className="panel analytics-chart"><div className="panel-heading"><div><h2>Produção no período</h2><p>{analytics.production.startedOrders} OPs abertas no intervalo · {analytics.production.pending} peças pendentes agora</p></div></div><div className="analytics-bars">{analytics.production.byMonth.map(item=>{const max=Math.max(...analytics.production.byMonth.map(x=>x.approved+x.rejected),1);return <div className="analytics-bar-row" key={item.period}><span>{item.period.slice(5)}</span><i><b style={{width:`${Math.max(3,item.approved/max*100)}%`}}/></i><strong>{item.approved.toLocaleString("pt-BR")} aprovadas</strong></div>})}{!analytics.production.byMonth.length&&<p className="empty-state">Não há apontamentos de produção no período.</p>}</div><small>{analytics.production.approved.toLocaleString("pt-BR")} aprovadas · {analytics.production.rejected.toLocaleString("pt-BR")} rejeitadas no período</small></article><article className="panel analytics-chart"><div className="panel-heading"><div><h2>Pedidos por situação</h2><p>{analytics.sales.orders} pedidos no intervalo</p></div></div><div className="analytics-status">{analytics.ordersByStatus.map(item=><div key={item.status}><StatusPill>{({draft:"Rascunho",confirmed:"Confirmado",partially_delivered:"Entrega parcial",delivered:"Entregue",cancelled:"Cancelado"})[item.status]??item.status}</StatusPill><b>{item.count}</b></div>)}{!analytics.ordersByStatus.length&&<p className="empty-state">Sem pedidos no período.</p>}</div></article><article className="panel analytics-chart"><div className="panel-heading"><div><h2>Receitas e despesas pagas</h2><p>Fluxo de caixa pelo período de pagamento</p></div></div><div className="analytics-cashflow">{analytics.cashflow.map(item=><div key={item.period}><b>{item.period}</b><span className="cash-income">Entradas {money(item.income)}</span><span className="cash-expense">Saídas {money(item.expense)}</span></div>)}{!analytics.cashflow.length&&<p className="empty-state">Não há pagamentos registrados no período.</p>}</div></article><article className="panel analytics-chart"><div className="panel-heading"><div><h2>Vendas por categoria</h2><p>Categoria do cadastro de produto</p></div></div><div className="analytics-status">{analytics.salesByCategory.map(item=><div key={item.category}><span>{item.category}</span><b>{money(item.revenue)}</b></div>)}{!analytics.salesByCategory.length&&<p className="empty-state">Sem vendas por categoria no período.</p>}</div></article></section>}

      <div className="dashboard-grid">
        <section className="panel production-panel">
          <div className="panel-heading">
            <div>
              <h2>Ordens em produção</h2>
              <p>Modelo, etapa e data de entrega</p>
            </div>
            <button
              className="text-button"
              onClick={() => onNavigate("production")}
            >
              Ver ordens <ArrowRight size={15} />
            </button>
          </div>
          {data.production.length ? (
            <div className="production-list">
              {data.production.slice(0, 4).map((lot) => (
                <article className="production-row" key={lot.id}>
                  <div className="production-info">
                    <div className="production-title">
                      <b>{lot.product}</b>
                      <span>{lot.id}</span>
                    </div>
                    <small>
                      {Number(lot.quantity).toLocaleString("pt-BR")} peças ·{" "}
                      {lot.assigned}
                    </small>
                    <div className="progress-track">
                      <i style={{ width: `${lot.progress}%` }} />
                    </div>
                  </div>
                  <div className="production-stage">
                    <StatusPill tone="blue">{lot.stage}</StatusPill>
                    <small>Entrega {date(lot.due)}</small>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty-state">Não há ordens de produção abertas.</p>
          )}
          <div
            className={`panel-footer-note ${data.overdueOrders ? "note-warning" : ""}`}
          >
            <span>
              {data.overdueOrders
                ? `${data.overdueOrders} ordens fora do prazo`
                : "Nenhuma ordem fora do prazo"}
            </span>
          </div>
        </section>

        <section className="panel stock-panel">
          <div className="panel-heading">
            <div>
              <h2>Estoque baixo</h2>
              <p>Insumos no mínimo ou abaixo dele</p>
            </div>
            <button
              className="icon-button"
              onClick={() => onNavigate("inventory")}
              aria-label="Abrir estoque"
            >
              <ArrowRight size={16} />
            </button>
          </div>
          {underMinimum.length ? (
            <div className="stock-list">
              {underMinimum.map((material) => (
                <article className="stock-row" key={material.id}>
                  <span className="stock-symbol">
                    <Package size={17} />
                  </span>
                  <div>
                    <b>{material.name}</b>
                    <small>
                      Mínimo {material.minimum} {material.unit}
                    </small>
                  </div>
                  <strong>
                    {material.quantity} <small>{material.unit}</small>
                  </strong>
                </article>
              ))}
            </div>
          ) : (
            <p className="empty-state">
              Todos os insumos estão acima do mínimo.
            </p>
          )}
          <button
            className="button button-soft stock-action"
            onClick={() => onNavigate("inventory")}
          >
            Abrir estoque
          </button>
        </section>

        <section className="panel orders-panel">
          <div className="panel-heading">
            <div>
              <h2>Pedidos recentes</h2>
              <p>Pedidos de lojistas e representantes</p>
            </div>
            <button
              className="text-button"
              onClick={() => onNavigate("orders")}
            >
              Ver pedidos <ArrowRight size={15} />
            </button>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Pedido</th>
                  <th>Cliente</th>
                  <th>Data</th>
                  <th>Peças</th>
                  <th>Total</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {data.orders.slice(0, 4).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <span className="id-cell">{order.id}</span>
                    </td>
                    <td>
                      <b className="cell-primary">{order.client}</b>
                    </td>
                    <td className="cell-muted">{date(order.date)}</td>
                    <td>{Number(order.items).toLocaleString("pt-BR")}</td>
                    <td>
                      <b className="cell-money">{money(order.total)}</b>
                    </td>
                    <td>
                      <StatusPill>{order.productionPending ? "Produção pendente" : order.status}</StatusPill>
                    </td>
                  </tr>
                ))}
                {!data.orders.length && (
                  <tr>
                    <td className="empty-state" colSpan="6">
                      Nenhum pedido cadastrado.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel capacity-panel">
          <div className="panel-heading">
            <div>
              <h2>Peças por etapa</h2>
              <p>Quantidade de peças em cada fase</p>
            </div>
          </div>
          <CapacityChart stages={analytics?.production?.byStage ?? data.production.reduce((groups, lot) => { const key=lot.stageKey??lot.stage; const found=groups.find(stage=>stage.stageKey===key); if(found)found.pending+=Number(lot.quantity); else groups.push({stageKey:key,label:lot.stage,pending:Number(lot.quantity)}); return groups; }, [])} />
        </section>
      </div>
    </>
  );
}

function CapacityChart({ stages }) {
  const total = stages.reduce((sum, stage) => sum + Number(stage.pending), 0);
  const counts = stages.map((stage) => Number(stage.pending));
  const largest = Math.max(...counts, 1);

  return (
    <>
      <div className="chart-legend">
        <span>
          <i className="legend-done" />
          Peças na etapa
        </span>
        <b>
          {total.toLocaleString("pt-BR")} <small>no total</small>
        </b>
      </div>
      <div className="bar-chart">
        {stages.map((stage, index) => (
          <div className="bar-group" key={stage.stageKey}>
            <b className="bar-value">{counts[index].toLocaleString("pt-BR")}</b>
            <div className="bar-track">
              <i style={{ width: `${(counts[index] / largest) * 100}%` }} />
            </div>
            <small>{stage.label}</small>
          </div>
        ))}
      </div>
    </>
  );
}
