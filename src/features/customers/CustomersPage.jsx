import { useCallback, useEffect, useState } from "react";
import { ArrowDownToLine, ChevronLeft, ChevronRight, Plus, Search, X } from "lucide-react";
import { api } from "../../lib/api-client.js";
import { StatusPill } from "../../components/ui/StatusPill.jsx";
import { CustomerDialog } from "./CustomerDialog.jsx";

export function CustomersPage({ onNotify }) {
  const [customers, setCustomers] = useState([]);
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("true");
  const [dialog, setDialog] = useState(null);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page,setPage]=useState(1);
  const [pageMeta,setPageMeta]=useState({page:1,pageSize:25,total:0});
  const [sort,setSort]=useState("name");
  const [direction,setDirection]=useState("asc");

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const params=new URLSearchParams({page:String(page),pageSize:"25",sort,direction,...(query?{query}:{}),...(activeFilter!=="all"?{active:activeFilter}:{})});
      const result=await api(`/customers?${params}`);
      setCustomers(result.items);setPageMeta(result);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [page,sort,direction,query,activeFilter]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const refresh = () => load();
    window.addEventListener("erp:refresh", refresh);
    return () => window.removeEventListener("erp:refresh", refresh);
  }, [load]);

  const rows=customers;

  const save = async (values) => {
    const editing = Boolean(dialog.customer);
    try {
      await api(editing ? `/customers/${dialog.customer.id}` : "/customers", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(values),
      });
      setDialog(null);
      await load();
      onNotify(editing ? "Cadastro atualizado." : "Cliente cadastrado.");
    } catch (saveError) {
      onNotify(saveError.message);
    }
  };

  const deactivate = async (customer) => {
    if (!window.confirm(`Inativar o cadastro de ${customer.name}?`)) return;
    try {
      await api(`/customers/${customer.id}`, { method: "DELETE" });
      await load();
      onNotify("Cliente inativado.");
    } catch (removeError) {
      onNotify(removeError.message);
    }
  };

  const exportCsv = async () => {
    let exportRows=rows;
    try{
      const params=new URLSearchParams({page:"1",pageSize:"100",sort,direction,...(query?{query}:{}),...(activeFilter!=="all"?{active:activeFilter}:{})});
      const first=await api(`/customers?${params}`);exportRows=[...first.items];
      for(let current=2;current<=Math.ceil(first.total/first.pageSize);current++){
        const next=await api(`/customers?${new URLSearchParams({page:String(current),pageSize:String(first.pageSize),sort,direction,...(query?{query}:{}),...(activeFilter!=="all"?{active:activeFilter}:{})})}`);exportRows.push(...next.items);
      }
    }catch(error){onNotify(`Não foi possível completar a exportação: ${error.message}`);return}
    const columns = [
      ["name", "Nome"],
      ["document", "CPF/CNPJ"],
      ["phone", "Telefone"],
      ["email", "E-mail"],
      ["city", "Cidade"],
      ["state", "UF"],
      ["status", "Situação"],
    ];
    const csvRows = [
      columns.map(([, label]) => label),
      ...exportRows.map((customer) => columns.map(([key]) => customer[key] ?? "")),
    ];
    const csv = csvRows
      .map((row) =>
        row
          .map((value) => `"${String(value).replaceAll('"', '""')}"`)
          .join(";"),
      )
      .join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    link.download = `clientes-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Clientes</h1>
          <p className="page-description">
            Cadastros e contatos comerciais da empresa.
          </p>
        </div>
        <button
          className="button button-primary"
          onClick={() => setDialog({ customer: null })}
        >
          <Plus size={16} /> Novo cliente
        </button>
      </section>
      {error && (
        <div className="inline-error" role="alert">
          {error} <button onClick={load}>Tentar de novo</button>
        </div>
      )}
      <section className="panel data-panel">
        <div className="data-toolbar">
          <div className="data-count">
            <b>{pageMeta.total}</b> {pageMeta.total === 1 ? "cliente" : "clientes"}
          </div>
          <div className="data-controls">
            <label className="table-search">
              <Search size={16} />
              <input
                placeholder="Buscar cliente"
                aria-label="Buscar cliente"
                value={query}
                onChange={(event) => {setPage(1);setQuery(event.target.value)}}
              />
            </label>
            <select
              className="filter-select"
              aria-label="Filtrar situação"
              value={activeFilter}
              onChange={(event) => {setPage(1);setActiveFilter(event.target.value)}}
            >
              <option value="true">Ativos</option>
              <option value="false">Inativos</option>
              <option value="all">Todos</option>
            </select>
            <label className="form-field"><span>Ordenar</span><select value={sort} onChange={event=>{setPage(1);setSort(event.target.value)}}><option value="name">Nome</option><option value="document">Documento</option><option value="city">Cidade</option><option value="createdAt">Cadastro</option></select></label>
            <select aria-label="Direção da ordenação" value={direction} onChange={event=>{setPage(1);setDirection(event.target.value)}}><option value="asc">Crescente</option><option value="desc">Decrescente</option></select>
            <button className="button button-outline" onClick={exportCsv}>
              <ArrowDownToLine size={15} /> Exportar
            </button>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Cliente</th>
                <th>CPF/CNPJ</th>
                <th>Telefone</th>
                <th>E-mail</th>
                <th>Cidade</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <b className="cell-primary">{customer.name}</b>
                  </td>
                  <td className="cell-muted">
                    {formatDocument(customer.document)}
                  </td>
                  <td className="cell-muted">{customer.phone || "—"}</td>
                  <td className="cell-muted">{customer.email || "—"}</td>
                  <td className="cell-muted">
                    {[customer.city, customer.state]
                      .filter(Boolean)
                      .join(" / ") || "—"}
                  </td>
                  <td>
                    <StatusPill tone={customer.active ? "success" : "neutral"}>
                      {customer.status}
                    </StatusPill>
                  </td>
                  <td className="row-actions customer-actions">
                    <button className="row-edit" onClick={async()=>{try{setHistory((await api(`/customers/${customer.id}/history`)).item)}catch(e){onNotify(e.message)}}}>Histórico</button>
                    <button
                      className="row-edit"
                      onClick={() => setDialog({ customer })}
                    >
                      Editar
                    </button>
                    {customer.active && (
                      <button
                        className="row-edit"
                        onClick={() => deactivate(customer)}
                      >
                        Inativar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr>
                  <td className="empty-state" colSpan="7">
                    {customers.length
                      ? "Nenhum cliente corresponde à busca."
                      : "Nenhum cliente cadastrado."}
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td className="empty-state" colSpan="7">
                    Carregando clientes…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-bottom"><span>{pageMeta.total===0?"Nenhum cliente":`Exibindo ${(page-1)*pageMeta.pageSize+1}–${Math.min(page*pageMeta.pageSize,pageMeta.total)} de ${pageMeta.total}`}</span><div><button className="icon-button" disabled={page<=1} onClick={()=>setPage(value=>value-1)} aria-label="Página anterior"><ChevronLeft size={16}/></button><span>Página {page} de {Math.max(1,Math.ceil(pageMeta.total/pageMeta.pageSize))}</span><button className="icon-button" disabled={page>=Math.ceil(pageMeta.total/pageMeta.pageSize)} onClick={()=>setPage(value=>value+1)} aria-label="Próxima página"><ChevronRight size={16}/></button></div></div>
      </section>
      {dialog && (
        <CustomerDialog
          customer={dialog.customer}
          onSave={save}
          onClose={() => setDialog(null)}
        />
      )}
      {history&&<CustomerHistoryDialog history={history} onClose={()=>setHistory(null)}/>}
    </>
  );
}

function CustomerHistoryDialog({history,onClose}){
  const money=(value)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(Number(value||0));
  const date=(value)=>value?new Intl.DateTimeFormat("pt-BR",{dateStyle:"medium"}).format(new Date(`${value}T12:00:00`)):"—";
  return <div className="modal-backdrop" onMouseDown={event=>event.target===event.currentTarget&&onClose()}><section className="dialog product-spec-dialog" role="dialog" aria-modal="true"><div className="dialog-heading"><div><p className="eyebrow">HISTÓRICO COMERCIAL</p><h2>{history.customer.name}</h2></div><button className="icon-button" aria-label="Fechar" onClick={onClose}><X size={18}/></button></div><section className="report-kpis"><article className="panel report-kpi"><span>Total comprado</span><b>{money(history.summary.orderedValue)}</b><small>{history.summary.orderCount} pedidos</small></article><article className="panel report-kpi"><span>Recebido</span><b>{money(history.summary.paidValue)}</b><small>Pagamentos registrados</small></article><article className="panel report-kpi"><span>Em aberto</span><b>{money(history.summary.pendingValue)}</b><small>Saldo das contas a receber</small></article></section><div className="purchase-lines-heading"><b>Produtos comprados</b></div><div className="table-scroll"><table><thead><tr><th>Produto</th><th>Peças</th><th>Valor</th></tr></thead><tbody>{history.products.map(item=><tr key={item.product}><td>{item.product}</td><td>{item.quantity}</td><td>{money(item.total)}</td></tr>)}{!history.products.length&&<tr><td colSpan="3" className="empty-state">Este cliente ainda não tem pedidos.</td></tr>}</tbody></table></div><div className="purchase-lines-heading"><b>Pedidos anteriores</b></div><div className="table-scroll"><table><thead><tr><th>Pedido</th><th>Data</th><th>Peças</th><th>Total</th><th>Pendente</th><th>Situação</th></tr></thead><tbody>{history.orders.map(order=><tr key={order.id}><td>{order.id}</td><td>{date(order.orderDate)}</td><td>{order.quantity}</td><td>{money(order.total)}</td><td>{money(order.pending)}</td><td>{order.status}</td></tr>)}</tbody></table></div></section></div>
}

function formatDocument(value) {
  if (!value) return "—";
  return value.length === 11
    ? value.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4")
    : value.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
}
