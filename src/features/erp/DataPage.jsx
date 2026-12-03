import { useEffect, useMemo, useState } from "react";
import { ArrowDownToLine, Boxes, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { MODULES } from "./module-config.js";
import { api } from "../../lib/api-client.js";
import { stockState } from "../../domain/production.js";
import { StatusPill } from "../../components/ui/StatusPill.jsx";

const money = (value) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(value || 0),
  );
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" })
        .format(new Date(`${value}T12:00:00`))
        .replace(" de ", " ")
    : "—";

export function DataPage({
  view,
  records,
  query = "",
  onCreate,
  onEdit,
  onExport,
  onMovement,
  onConfigure,
}) {
  const [supplierHistory,setSupplierHistory]=useState(null);
  const [supplierHistoryError,setSupplierHistoryError]=useState("");
  const [reservations,setReservations]=useState({});
  const [productStock,setProductStock]=useState({});
  const [page,setPage]=useState(1);
  const [sort,setSort]=useState("createdAt");
  const [direction,setDirection]=useState("desc");
  const [remote,setRemote]=useState({items:records,total:records.length,page:1,pageSize:50});
  const module = MODULES[view];
  const pagedCollection=Boolean(module?.collection&&!['orders','production'].includes(module.collection));
  useEffect(()=>{setPage(1);setSort(module?.columns?.[0]?.[0]??"name")},[query,view]);
  useEffect(()=>{
    if(view==="inventory"){api("/inventory/reservations").then(({items})=>setReservations(items??{})).catch(()=>setReservations({}));}
    if(view==="products"){api("/products/stock-summary").then(({items})=>setProductStock(items??{})).catch(()=>setProductStock({}));}
    if(!pagedCollection){setRemote({items:Array.isArray(records)?records:[],total:Array.isArray(records)?records.length:0,page:1,pageSize:50});return}
    let cancelled=false;
    const params=new URLSearchParams({page:String(page),pageSize:"50",sort,direction,...(query?{query}:{})});
    api(`/${module.collection}?${params}`).then(result=>{if(!cancelled)setRemote(result)}).catch(()=>{if(!cancelled)setRemote({items:Array.isArray(records)?records:[],total:Array.isArray(records)?records.length:0,page:1,pageSize:50})});
    return()=>{cancelled=true};
  },[module?.collection,pagedCollection,query,page,sort,direction,records,view]);
  const rows=useMemo(()=>remote.items??[],[remote.items]);
  const pageCount=Math.max(1,Math.ceil((remote.total??0)/(remote.pageSize??50)));
  return (
    <>
      <section className="page-heading">
        <div>
          <h1>{module.title}</h1>
          <p className="page-description">{module.description}</p>
        </div>
        <button className="button button-primary" onClick={onCreate}>
          <Plus size={16} /> {module.action}
        </button>
      </section>
      <section className="panel data-panel">
        <div className="data-toolbar">
          <div className="data-count">
            <b>{remote.total??rows.length}</b>{" "}
            {(remote.total??rows.length) === 1 ? module.singular : module.plural}
          </div>
          <div className="data-controls">
            <button className="button button-outline" onClick={onExport}>
              <ArrowDownToLine size={15} /> Exportar
            </button>
            {pagedCollection&&<><label className="form-field"><span>Ordenar por</span><select value={sort} onChange={event=>{setPage(1);setSort(event.target.value)}}>{module.columns.filter(([key])=>/^[a-zA-Z][a-zA-Z0-9_]{0,48}$/.test(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><select aria-label="Direção da ordenação" value={direction} onChange={event=>{setPage(1);setDirection(event.target.value)}}><option value="asc">Crescente</option><option value="desc">Decrescente</option></select></>}
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {module.columns.map(([, label]) => (
                  <th key={label}>{label}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  {module.columns.map(([key, , format]) => (
                    <td key={key}>
                      {view === "inventory" && key === "quantity" ? (
                        <>
                          {row.quantity}
                          {Number(reservations[row.id] || 0) > 0 && (
                            <small style={{ display: "block" }} className="cell-muted">
                              {reservations[row.id]} reserv. · {Math.max(0, Number(row.quantity) - Number(reservations[row.id]))} livre
                            </small>
                          )}
                        </>
                      ) : view === "products" && key === "stock" ? (
                        (() => {
                          const s = productStock[row.id];
                          if (!s) return <span className="cell-muted">Sem grade</span>;
                          const free = Math.max(0, Number(s.stockOnHand || 0) - Number(s.reservedQuantity || 0));
                          return (
                            <>
                              {Number(s.stockOnHand || 0).toLocaleString("pt-BR")} pç
                              {Number(s.reservedQuantity || 0) > 0 && (
                                <small style={{ display: "block" }} className="cell-muted">
                                  {s.reservedQuantity} reserv. · {free} livre
                                </small>
                              )}
                            </>
                          );
                        })()
                      ) : (
                        renderCell(row, key, format)
                      )}
                    </td>
                  ))}
                  <td className="row-actions">
                    {view === "inventory" && (
                      <button
                        className="row-edit"
                        onClick={() => onMovement(row)}
                        aria-label={`Movimentar estoque de ${row.name}`}
                      >
                        Movimentar
                      </button>
                    )}
                    {view === "products" && (
                      <button
                        className="row-edit"
                        onClick={() => onConfigure(row)}
                        aria-label={`Editar variações e ficha técnica de ${row.name}`}
                      >
                        Grade e ficha
                      </button>
                    )}
                    {view === "suppliers" && (
                      <button className="row-edit" onClick={async()=>{try{setSupplierHistoryError("");setSupplierHistory((await api(`/suppliers/${row.id}/history`)).item)}catch(error){setSupplierHistoryError(error.message)}}}>
                        Histórico
                      </button>
                    )}
                    <button
                      className="row-edit"
                      onClick={() => onEdit(row)}
                      aria-label={`Editar ${row.name ?? row.id}`}
                    >
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td
                    className="empty-state"
                    colSpan={module.columns.length + 1}
                  >
                    Nenhum registro encontrado.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-bottom">
          <span>
            {remote.total===0?"Nenhum registro":`Exibindo ${(page-1)*(remote.pageSize??50)+1}–${Math.min(page*(remote.pageSize??50),remote.total)} de ${remote.total}`}
          </span>
          {pagedCollection&&<div><button className="icon-button" disabled={page<=1} onClick={()=>setPage(current=>current-1)} aria-label="Página anterior"><ChevronLeft size={16}/></button><span>Página {page} de {pageCount}</span><button className="icon-button" disabled={page>=pageCount} onClick={()=>setPage(current=>current+1)} aria-label="Próxima página"><ChevronRight size={16}/></button></div>}
        </div>
      </section>
      {view === "inventory" && (
        <p className="module-hint">
          <Boxes size={16} /> A situação compara a quantidade disponível com o
          mínimo de cada insumo.
        </p>
      )}
      {supplierHistoryError&&<div className="inline-error" role="alert">{supplierHistoryError}<button onClick={()=>setSupplierHistoryError("")}>Fechar</button></div>}
      {supplierHistory&&<SupplierHistoryDialog history={supplierHistory} onClose={()=>setSupplierHistory(null)}/>}
    </>
  );
}

function SupplierHistoryDialog({history,onClose}){
 const summary=history.summary;
 return <div className="modal-backdrop" onMouseDown={event=>event.target===event.currentTarget&&onClose()}><section className="dialog product-spec-dialog" role="dialog" aria-modal="true" aria-labelledby="supplier-history-title"><div className="dialog-heading"><div><p className="eyebrow">FORNECEDOR</p><h2 id="supplier-history-title">{history.supplier.name}</h2></div><button className="icon-button" aria-label="Fechar" onClick={onClose}><X size={18}/></button></div><section className="report-kpis"><article className="panel report-kpi"><span>Compras registradas</span><b>{summary.purchaseCount}</b><small>{money(summary.totalSpent)} no total</small></article><article className="panel report-kpi"><span>Prazo médio</span><b>{summary.averageLeadDays===null?"—":`${summary.averageLeadDays} dias`}</b><small>Da criação até o recebimento integral</small></article><article className="panel report-kpi"><span>Qualidade e prazo</span><b>{summary.averageRating??"—"} / 5</b><small>{summary.onTimeRate??0}% pontuais · qualidade {summary.averageQuality??"—"}/5</small></article></section><SupplierEvaluationForm supplierId={history.supplier.id} initial={history.evaluations??[]}/><div className="purchase-lines-heading"><b>Preços praticados</b></div><div className="table-scroll"><table><thead><tr><th>Material</th><th>Menor preço</th><th>Médio</th><th>Maior preço</th><th>Compras</th></tr></thead><tbody>{history.prices.map(price=><tr key={price.materialId}><td>{price.material}</td><td>{money(price.lowestPrice)}</td><td>{money(price.averagePrice)}</td><td>{money(price.highestPrice)}</td><td>{price.purchaseCount}</td></tr>)}{!history.prices.length&&<tr><td className="empty-state" colSpan="5">Ainda não há compras com este fornecedor.</td></tr>}</tbody></table></div><div className="purchase-lines-heading"><b>Histórico de compras</b></div><div className="table-scroll"><table><thead><tr><th>Compra</th><th>Data</th><th>Situação</th><th>Materiais</th><th>Total</th></tr></thead><tbody>{history.purchases.map(purchase=><tr key={purchase.id}><td>{purchase.id}</td><td>{date(purchase.createdAt?.slice(0,10))}</td><td>{purchase.status}</td><td>{purchase.lines.map(line=>`${line.material} (${line.receivedQuantity}/${line.quantity})`).join(", ")}</td><td>{money(purchase.total)}</td></tr>)}{!history.purchases.length&&<tr><td className="empty-state" colSpan="5">Nenhuma compra registrada.</td></tr>}</tbody></table></div></section></div>
}

function SupplierEvaluationForm({supplierId,initial}){const [items,setItems]=useState(initial);const [rating,setRating]=useState("5");const [quality,setQuality]=useState("5");const [onTime,setOnTime]=useState("true");const [notes,setNotes]=useState("");const [error,setError]=useState("");const save=async(event)=>{event.preventDefault();setError("");try{const result=await api(`/suppliers/${supplierId}/evaluations`,{method:"POST",body:JSON.stringify({rating:Number(rating),quality:Number(quality),onTime:onTime==="true",notes})});setItems(result.items);setNotes("")}catch(e){setError(e.message)}};return <><div className="purchase-lines-heading"><b>Avaliações de fornecimento</b></div><form className="supplier-evaluation-form" onSubmit={save}><label className="form-field"><span>Avaliação geral</span><select value={rating} onChange={e=>setRating(e.target.value)}>{[5,4,3,2,1].map(n=><option key={n}>{n}</option>)}</select></label><label className="form-field"><span>Qualidade</span><select value={quality} onChange={e=>setQuality(e.target.value)}>{[5,4,3,2,1].map(n=><option key={n}>{n}</option>)}</select></label><label className="form-field"><span>Entrega</span><select value={onTime} onChange={e=>setOnTime(e.target.value)}><option value="true">No prazo</option><option value="false">Atrasada</option></select></label><label className="form-field"><span>Observação</span><input value={notes} onChange={e=>setNotes(e.target.value)} maxLength="1000"/></label><button className="button button-outline">Salvar avaliação</button></form>{error&&<p className="inline-error">{error}</p>}<div className="supplier-evaluation-history">{items.slice(0,5).map(item=><span key={item.id}>{date(item.evaluatedAt?.slice(0,10))} · geral {item.rating}/5 · qualidade {item.quality}/5 · {item.onTime?"no prazo":"atrasada"}{item.notes?` · ${item.notes}`:""}</span>)}</div></>}

function renderCell(row, key, format) {
  const value = row[key];
  if (format === "money") return <b className="cell-money">{money(value)}</b>;
  if (format === "profit")
    return (
      <b className="cell-profit">
        {money(Number(row.total || 0) - Number(row.cost || 0))}
      </b>
    );
  if (format === "date")
    return <span className="cell-muted">{date(value)}</span>;
  if (format === "number") return Number(value).toLocaleString("pt-BR");
  if (format === "stock")
    return (
      <StatusPill
        tone={
          stockState(row.quantity, row.minimum) === "ok"
            ? "success"
            : row.quantity
              ? "warning"
              : "danger"
        }
      >
        {stockState(row.quantity, row.minimum) === "ok"
          ? "Em dia"
          : row.quantity
            ? "Repor"
            : "Sem estoque"}
      </StatusPill>
    );
  if (format === "role")
    return (
      <StatusPill>
        {{
          owner: "Proprietária",
          manager: "Gerente",
          production: "Produção",
          sales: "Comercial",
        }[value] ?? value}
      </StatusPill>
    );
  if (format === "status" || format === "stage" || format === "priority")
    return <StatusPill>{value}</StatusPill>;
  if (key === "id") return <span className="id-cell">{value}</span>;
  if (["name", "client", "product"].includes(key))
    return <b className="cell-primary">{value}</b>;
  return <span className="cell-muted">{value ?? "—"}</span>;
}
