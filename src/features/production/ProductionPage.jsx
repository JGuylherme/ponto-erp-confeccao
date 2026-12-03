import { useCallback, useEffect, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Pencil, Plus, RotateCw, XCircle } from "lucide-react";
import { api } from "../../lib/api-client.js";
import { StatusPill } from "../../components/ui/StatusPill.jsx";
import { ProductionOrderDialog } from "./ProductionOrderDialog.jsx";
import { ProductionCompletionDialog } from "./ProductionCompletionDialog.jsx";

const FLOW = ["planning","separation","cutting","sewing","finishing","quality","completed"];
const LABELS = {
  planning: "Planejamento",
  separation: "Separação de materiais",
  cutting: "Corte",
  sewing: "Costura",
  finishing: "Acabamento",
  quality: "Revisão de qualidade",
  completed: "Concluída",
  cancelled: "Cancelada",
};
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(
        new Date(`${value}T12:00:00`),
      )
    : "—";

export function ProductionPage({ onNotify, onChanged }) {
  const [orders, setOrders] = useState([]);
  const [workflow,setWorkflow]=useState([]);const [workflowOpen,setWorkflowOpen]=useState(false);
  const [employees,setEmployees]=useState([]);const [progressOrder,setProgressOrder]=useState(null);const [employeeManager,setEmployeeManager]=useState(false);
  const [page,setPage]=useState(1);const [pageMeta,setPageMeta]=useState({total:0,pageSize:20});
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [completing, setCompleting] = useState(null);
  const [events, setEvents] = useState({});
  const [details, setDetails] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [orderResult,workflowResult,employeeResult]=await Promise.all([api(`/production-orders?page=${page}&pageSize=20&sort=dueDate&direction=asc`),api("/production-workflow"),api("/employees")]);setOrders(orderResult.items);setPageMeta(orderResult);setWorkflow(workflowResult.items);setEmployees(employeeResult.items.filter(item=>item.active));
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [page]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const refresh = () => load();
    window.addEventListener("erp:refresh", refresh);
    return () => window.removeEventListener("erp:refresh", refresh);
  }, [load]);

  const create = async (values) => {
    try {
      await api("/production-orders", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setCreating(false);
      await load();
      onChanged?.();
      onNotify("Ordem de produção criada.");
    } catch (createError) {
      onNotify(createError.message);
    }
  };

  const updateOrder = async (values) => {
    try {
      await api(`/production-orders/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify(values),
      });
      setEditing(null);
      await load();
      onChanged?.();
      onNotify("Ordem de produção atualizada.");
    } catch (updateError) {
      onNotify(updateError.message);
    }
  };

  const advance = async (order) => {
    if (order.stageType === "quality") {
      try {
        setCompleting((await api(`/production-orders/${order.id}`)).item);
      } catch (loadError) {
        onNotify(loadError.message);
      }
      return;
    }
    const index=workflow.findIndex(stage=>stage.stageKey===order.stageKey);const next=workflow[index+1];if(!next)return;
    try {
      await api(`/production-orders/${order.id}/advance`, {
        method: "POST",
        body: JSON.stringify({ nextStageKey:next.stageKey }),
      });
      await load();
      onChanged?.();
      onNotify(
        order.status === "planning"
          ? "Materiais reservados. Ordem iniciada na separação."
          : `Ordem avançada para ${next.label.toLowerCase()}.`,
      );
    } catch (actionError) {
      onNotify(actionError.message);
    }
  };

  const cancel = async (order) => {
    if (
      !window.confirm(
        `Cancelar a ordem ${order.id}? As reservas de material serão liberadas.`,
      )
    )
      return;
    try {
      await api(`/production-orders/${order.id}/cancel`, { method: "POST" });
      await load();
      onChanged?.();
      onNotify("Ordem cancelada e reservas liberadas.");
    } catch (actionError) {
      onNotify(actionError.message);
    }
  };

  const complete = async (values) => {
    try {
      await api(`/production-orders/${completing.id}/complete`, {
        method: "POST",
        body: JSON.stringify(values),
      });
      setCompleting(null);
      await load();
      onChanged?.();
      onNotify(
        "Produção registrada. Peças aprovadas adicionadas ao estoque de produtos.",
      );
    } catch (actionError) {
      onNotify(actionError.message);
    }
  };
  const progress=async values=>{try{await api(`/production-orders/${progressOrder.id}/progress`,{method:"POST",body:JSON.stringify(values)});setProgressOrder(null);await load();onChanged?.();onNotify("Apontamento de produção registrado.")}catch(e){onNotify(e.message)}};

  const toggleEvents = async (order) => {
    if (events[order.id])
      return setEvents((current) => ({ ...current, [order.id]: null }));
    try {
      const [eventResponse, detailResponse] = await Promise.all([
        api(`/production-orders/${order.id}/events`),
        api(`/production-orders/${order.id}`),
      ]);
      setEvents((current) => ({ ...current, [order.id]: eventResponse.items }));
      setDetails((current) => ({
        ...current,
        [order.id]: detailResponse.item,
      }));
    } catch (loadError) {
      onNotify(loadError.message);
    }
  };

  const active = orders.filter(
    (order) => !["completed", "cancelled"].includes(order.status),
  );
  const plannedPieces = active.reduce(
    (sum, order) => sum + order.plannedQuantity,
    0,
  );
  const inQuality = active.filter((order) => order.status === "quality").length;

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Produção</h1>
          <p className="page-description">
            Ordens, reserva de materiais e peças concluídas.
          </p>
        </div>
        <div className="page-actions"><button className="button button-outline" onClick={()=>setEmployeeManager(true)}>Equipe</button><button
          className="button button-primary"
          onClick={() => setCreating(true)}
        >
          <Plus size={16} /> Nova ordem
        </button></div>
        <button className="button button-outline" onClick={()=>setWorkflowOpen(true)}>Configurar etapas</button>
      </section>
      <section className="metric-grid production-metrics">
        <article className="metric-card metric-card-yellow">
          <div className="metric-top">Ordens em andamento</div>
          <strong className="metric-value">{active.length}</strong>
          <small>Planejamento até qualidade</small>
        </article>
        <article className="metric-card metric-card-blue">
          <div className="metric-top">Peças planejadas</div>
          <strong className="metric-value">
            {plannedPieces.toLocaleString("pt-BR")}
          </strong>
          <small>Nas ordens em andamento</small>
        </article>
        <article className="metric-card metric-card-green">
          <div className="metric-top">Aguardando qualidade</div>
          <strong className="metric-value">{inQuality}</strong>
          <small>Ordens prontas para conferência</small>
        </article>
      </section>
      {error && (
        <div className="inline-error" role="alert">
          {error} <button onClick={load}>Tentar de novo</button>
        </div>
      )}
      <section className="panel data-panel">
        <div className="data-toolbar">
          <b>Ordens de produção</b>
          <span className="cell-muted">{pageMeta.total} registros</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Ordem</th>
                <th>Produto</th>
                <th>Peças</th>
                <th>Etapa</th>
                <th>Responsável</th>
                <th>Entrega</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <ProductionRow
                  key={order.id}
                  order={order}
                  events={events[order.id]}
                  details={details[order.id]}
                  stages={workflow}
                  onAdvance={() => advance(order)}
                  onCancel={() => cancel(order)}
                  onEdit={async()=>{try{setEditing((await api(`/production-orders/${order.id}`)).item)}catch(e){onNotify(e.message)}}}
                  onEvents={() => toggleEvents(order)}
                  onProgress={async()=>{try{setProgressOrder((await api(`/production-orders/${order.id}`)).item)}catch(e){onNotify(e.message)}}}
                />
              ))}
              {!loading && !orders.length && (
                <tr>
                  <td colSpan="7" className="empty-state">
                    Nenhuma ordem de produção cadastrada.
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan="7" className="empty-state">
                    Carregando ordens…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-bottom"><span>{orders.length} ordens nesta página</span><div><button className="icon-button" disabled={page<=1} onClick={()=>setPage(p=>p-1)} aria-label="Página anterior"><ChevronLeft size={16}/></button><span>Página {page} de {Math.max(1,Math.ceil(pageMeta.total/pageMeta.pageSize))}</span><button className="icon-button" disabled={page>=Math.ceil(pageMeta.total/pageMeta.pageSize)} onClick={()=>setPage(p=>p+1)} aria-label="Próxima página"><ChevronRight size={16}/></button></div></div>
      </section>
      {creating && (
        <ProductionOrderDialog
          onCreate={create}
          onClose={() => setCreating(false)}
        />
      )}
      {editing && (
        <ProductionOrderDialog
          order={editing}
          onCreate={updateOrder}
          onClose={() => setEditing(null)}
        />
      )}
      {completing && (
        <ProductionCompletionDialog
          order={completing}
          onComplete={complete}
          onClose={() => setCompleting(null)}
        />
      )}
      {progressOrder&&<ProductionProgressDialog order={progressOrder} employees={employees} onSave={progress} onClose={()=>setProgressOrder(null)}/>}
      {workflowOpen&&<WorkflowDialog steps={workflow} onClose={()=>setWorkflowOpen(false)} onSaved={async steps=>{try{const response=await api("/production-workflow",{method:"PUT",body:JSON.stringify({steps})});setWorkflow(response.items);setWorkflowOpen(false);await load();onNotify("Fluxo de produção atualizado.")}catch(e){onNotify(e.message)}}}/>}
      {employeeManager&&<EmployeesDialog employees={employees} onClose={()=>setEmployeeManager(false)} onSave={async values=>{try{await api("/employees",{method:"POST",body:JSON.stringify(values)});await load();onNotify("Funcionário cadastrado.")}catch(e){onNotify(e.message)}}}/>}
    </>
  );
}

function ProductionRow({
  order,
  events,
  details,
  stages,
  onAdvance,
  onCancel,
  onEdit,
  onEvents,
  onProgress,
}) {
  const active = !["completed", "cancelled"].includes(order.status);
  const index=stages.findIndex(stage=>stage.stageKey===order.stageKey);const next=stages[index+1];
  const action =
    order.stageType === "quality"
      ? "Registrar resultado"
      : next
        ? `Avançar: ${next.label}`
        : "";
  return (
    <>
      <tr>
        <td>
          <button className="id-cell button-link" onClick={onEvents}>
            {order.id}
          </button>
        </td>
        <td>
          <b className="cell-primary">{order.product}</b>
        </td>
        <td>{order.plannedQuantity.toLocaleString("pt-BR")}</td>
        <td>
          <StatusPill
            tone={
              order.status === "completed"
                ? "success"
                : order.status === "quality"
                  ? "warning"
                  : "blue"
            }
          >
            {order.stage||LABELS[order.status]}
          </StatusPill>
        </td>
        <td className="cell-muted">{order.assigned}</td>
        <td className="cell-muted">{date(order.dueDate)}</td>
        <td className="row-actions production-actions">
          {active && (
            <button className="row-edit" onClick={onProgress}>Apontar etapa</button>
          )}
          {active && (
            <button className="row-edit" onClick={onAdvance}>
              <Check size={13} /> {action}
            </button>
          )}
          {active && (
            <button className="row-edit" onClick={onEdit}>
              <Pencil size={13} /> Editar
            </button>
          )}
          {["planning", "separation"].includes(order.status) && (
            <button className="row-edit" onClick={onCancel}>
              <XCircle size={13} /> Cancelar
            </button>
          )}
          <button className="row-edit" onClick={onEvents}>
            <Clock3 size={13} /> Histórico
          </button>
        </td>
      </tr>
      {events && (
        <tr>
          <td colSpan="7" className="production-event-cell">
            {details?.materials?.length > 0 && (
              <div className="production-materials">
                <b>Materiais da ficha técnica</b>
                {details.materials.map((material) => (
                  <span key={material.materialId}>
                    {material.material}: {material.requiredQuantity}{" "}
                    {material.unit} · {material.consumedQuantity} consumidos
                    {details.materialsReserved ? " · reservado" : ""}
                  </span>
                ))}
              </div>
            )}
            {events.length
              ? events.map((event) => (
                  <span key={event.id}>
                    <b>{LABELS[event.toStatus] ?? event.toStatus}</b> ·{" "}
                    {new Intl.DateTimeFormat("pt-BR", {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(
                      new Date(`${event.createdAt.replace(" ", "T")}Z`),
                    )}{" "}
                    · {event.employee||event.userName||"Equipe"}
                    {event.startedAt&&event.completedAt?` · ${Math.max(0,Math.round((new Date(event.completedAt)-new Date(event.startedAt))/60000))} min`:""}
                    {event.processedQuantity
                      ? ` · ${event.approvedQuantity} aprovadas, ${event.rejectedQuantity} rejeitadas`
                      : ""}
                    {event.notes ? ` · ${event.notes}` : ""}
                  </span>
                ))
              : "Nenhuma etapa registrada."}
          </td>
        </tr>
      )}
    </>
  );
}

function ProductionProgressDialog({order,employees,onSave,onClose}){const [processedQuantity,setProcessed]=useState("1");const [approvedQuantity,setApproved]=useState("1");const [rejectedQuantity,setRejected]=useState("0");const [employeeId,setEmployee]=useState(order.assignedEmployeeId??"");const [laborCost,setLabor]=useState("0");const [otherCost,setOther]=useState("0");const [notes,setNotes]=useState("");const [startedAt,setStartedAt]=useState("");const [completedAt,setCompletedAt]=useState("");return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="dialog production-dialog" role="dialog" aria-modal="true"><div className="dialog-heading"><div><p className="eyebrow">{order.id} · {order.stage}</p><h2>Apontar etapa</h2><p className="page-description">Registre equipe, quantidade, duração e custo desta etapa.</p></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><XCircle size={18}/></button></div><form onSubmit={e=>{e.preventDefault();onSave({processedQuantity:Number(processedQuantity),approvedQuantity:Number(approvedQuantity),rejectedQuantity:Number(rejectedQuantity),employeeId:employeeId||null,laborCost:Number(laborCost),otherCost:Number(otherCost),notes,startedAt:startedAt?new Date(startedAt).toISOString():undefined,completedAt:completedAt?new Date(completedAt).toISOString():undefined})}}><div className="form-grid"><label className="form-field"><span>Funcionário</span><select value={employeeId} onChange={e=>setEmployee(e.target.value)}><option value="">Sem funcionário cadastrado</option>{employees.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="form-field"><span>Processadas</span><input type="number" min="1" step="1" value={processedQuantity} onChange={e=>setProcessed(e.target.value)} required/></label><label className="form-field"><span>Aprovadas</span><input type="number" min="0" step="1" value={approvedQuantity} onChange={e=>setApproved(e.target.value)}/></label><label className="form-field"><span>Rejeitadas</span><input type="number" min="0" step="1" value={rejectedQuantity} onChange={e=>setRejected(e.target.value)}/></label><label className="form-field"><span>Início</span><input type="datetime-local" value={startedAt} onChange={e=>setStartedAt(e.target.value)}/></label><label className="form-field"><span>Conclusão</span><input type="datetime-local" value={completedAt} onChange={e=>setCompletedAt(e.target.value)}/></label><label className="form-field"><span>Mão de obra (R$)</span><input type="number" min="0" step="0.01" value={laborCost} onChange={e=>setLabor(e.target.value)}/></label><label className="form-field"><span>Outros custos (R$)</span><input type="number" min="0" step="0.01" value={otherCost} onChange={e=>setOther(e.target.value)}/></label><label className="form-field customer-wide"><span>Observações</span><textarea rows="2" maxLength="1000" value={notes} onChange={e=>setNotes(e.target.value)}/></label></div><div className="dialog-actions"><span/><button type="button" className="button button-outline" onClick={onClose}>Cancelar</button><button className="button button-primary">Salvar apontamento</button></div></form></section></div>}

function WorkflowDialog({steps,onClose,onSaved}){
 const [rows,setRows]=useState(steps.map(step=>({...step})));const update=(index,field,value)=>setRows(current=>current.map((row,i)=>i===index?{...row,[field]:value}:row));const move=(index,offset)=>setRows(current=>{const target=index+offset;if(target<1||target>=current.length-1)return current;const next=[...current];[next[index],next[target]]=[next[target],next[index]];return next});
 return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="dialog production-dialog" role="dialog" aria-modal="true"><div className="dialog-heading"><div><p className="eyebrow">CONFIGURAÇÃO</p><h2>Etapas de produção</h2><p className="page-description">Edite, inclua, remova e reordene as etapas. Planejamento inicia e qualidade encerra o fluxo.</p></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><XCircle size={18}/></button></div><div className="workflow-list">{rows.map((row,index)=><div className="workflow-item" key={row.stageKey}><span>{index+1}</span><input aria-label="Nome da etapa" value={row.label} maxLength="80" onChange={e=>update(index,"label",e.target.value)}/><select aria-label="Tipo da etapa" value={row.stageType} disabled={index===0||index===rows.length-1} onChange={e=>update(index,"stageType",e.target.value)}><option value="planning">Planejamento</option><option value="separation">Separação</option><option value="cutting">Corte</option><option value="sewing">Costura</option><option value="finishing">Acabamento</option><option value="quality">Qualidade</option><option value="custom">Etapa personalizada</option></select>{index>1&&<button className="icon-button" title="Mover etapa para cima" aria-label="Mover etapa para cima" onClick={()=>move(index,-1)}><ChevronUp size={16}/></button>}{index<rows.length-2&&<button className="icon-button" title="Mover etapa para baixo" aria-label="Mover etapa para baixo" onClick={()=>move(index,1)}><ChevronDown size={16}/></button>}{index>0&&index<rows.length-1&&<button className="icon-button" aria-label="Remover etapa" onClick={()=>setRows(current=>current.filter((_,i)=>i!==index))}><XCircle size={16}/></button>}</div>)}</div><div className="dialog-actions"><button className="button button-outline" onClick={()=>setRows(current=>[...current.slice(0,-1),{stageKey:`etapa_${Date.now()}`,label:"Nova etapa",stageType:"custom",enabled:true},current.at(-1)])}>Adicionar etapa</button><span/><button className="button button-outline" onClick={onClose}>Cancelar</button><button className="button button-primary" onClick={()=>onSaved(rows)}>Salvar fluxo</button></div></section></div>
}

function EmployeesDialog({employees,onClose,onSave}){const [name,setName]=useState("");const [role,setRole]=useState("");const [email,setEmail]=useState("");return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="dialog" role="dialog" aria-modal="true"><div className="dialog-heading"><div><p className="eyebrow">EQUIPE</p><h2>Funcionários</h2><p className="page-description">Cadastre a equipe que pode ser apontada nas ordens.</p></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><XCircle size={18}/></button></div><div className="employee-list">{employees.map(employee=><div key={employee.id}><b>{employee.name}</b><span>{employee.role||"Sem função definida"}</span></div>)}{!employees.length&&<p className="empty-state">Nenhum funcionário cadastrado.</p>}</div><form onSubmit={e=>{e.preventDefault();onSave({name,role,email});setName("");setRole("");setEmail("")}}><div className="form-grid"><label className="form-field"><span>Nome</span><input value={name} onChange={e=>setName(e.target.value)} required maxLength="120"/></label><label className="form-field"><span>Função</span><input value={role} onChange={e=>setRole(e.target.value)} maxLength="100"/></label><label className="form-field"><span>E-mail</span><input type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label></div><div className="dialog-actions"><span/><button type="button" className="button button-outline" onClick={onClose}>Fechar</button><button className="button button-primary">Cadastrar funcionário</button></div></form></section></div>}
