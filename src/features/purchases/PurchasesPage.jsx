import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Plus, Truck } from "lucide-react";
import { api } from "../../lib/api-client.js";
import { StatusPill } from "../../components/ui/StatusPill.jsx";
import { PurchaseDialog } from "./PurchaseDialog.jsx";
import { ReceivePurchaseDialog } from "./ReceivePurchaseDialog.jsx";

const money = (value) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Number(value || 0),
  );
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(
        new Date(`${value}T12:00:00`),
      )
    : "—";

export function PurchasesPage({ onNotify, onChanged }) {
  const [items, setItems] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [receiving, setReceiving] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page,setPage]=useState(1);const [pageMeta,setPageMeta]=useState({page:1,pageSize:25,total:0,summary:{pendingValue:0,receivedCount:0}});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [purchaseResponse, supplierResponse, materialResponse] =
        await Promise.all([
          api(`/purchases?page=${page}&pageSize=25`),
          api("/suppliers"),
          api("/materials"),
        ]);
      setItems(purchaseResponse.items);setPageMeta(purchaseResponse);
      setSuppliers(supplierResponse.items);
      setMaterials(materialResponse.items);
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

  const pendingValue = useMemo(
    () =>
      items
        .filter(
          (item) =>
            item.status === "draft" ||
            item.status === "approved" ||
            item.status === "partially_received",
        )
        .reduce((sum, item) => sum + Number(item.total), 0),
    [items],
  );

  const save = async (data) => {
    try {
      if (editing) {
        await api(`/purchases/${editing.id}`, { method: "PUT", body: JSON.stringify(data) });
        setEditing(null);
        await load();
        onChanged?.();
        onNotify("Compra atualizada.");
      } else {
        await api("/purchases", { method: "POST", body: JSON.stringify(data) });
        setCreating(false);
        await load();
        onChanged?.();
        onNotify("Compra registrada como rascunho.");
      }
    } catch (saveError) {
      onNotify(saveError.message);
    }
  };

  const cancelPurchase = async (purchase) => {
    if (!window.confirm(`Cancelar a compra ${purchase.id}?`)) return;
    try {
      await api(`/purchases/${purchase.id}/cancel`, { method: "POST" });
      await load();
      onChanged?.();
      onNotify("Compra cancelada.");
    } catch (actionError) {
      onNotify(actionError.message);
    }
  };

  const approve = async (purchase) => {
    try {
      await api(`/purchases/${purchase.id}/approve`, { method: "POST" });
      await load();
      onChanged?.();
      onNotify("Compra aprovada e conta a pagar criada.");
    } catch (actionError) {
      onNotify(actionError.message);
    }
  };

  const receive = async (lines) => {
    try {
      await api(`/purchases/${receiving.id}/receive`, {
        method: "POST",
        body: JSON.stringify({ lines }),
      });
      setReceiving(null);
      await load();
      onChanged?.();
      onNotify("Recebimento registrado e saldo do estoque atualizado.");
    } catch (actionError) {
      onNotify(actionError.message);
    }
  };

  return (
    <>
      <section className="page-heading">
        <div>
          <h1>Compras</h1>
          <p className="page-description">
            Solicitações, aprovações e recebimento de matéria-prima.
          </p>
        </div>
        <button
          className="button button-primary"
          onClick={() => setCreating(true)}
        >
          <Plus size={16} /> Nova compra
        </button>
      </section>
      <section className="metric-grid purchase-metrics">
        <article className="metric-card metric-card-yellow">
          <div className="metric-top">Compras registradas</div>
          <b className="metric-value">{pageMeta.total}</b>
          <small>Pedidos de compra</small>
        </article>
        <article className="metric-card metric-card-blue">
          <div className="metric-top">Valor em compras abertas</div>
          <b className="metric-value">{money(pageMeta.summary?.pendingValue??pendingValue)}</b>
          <small>Aguardando recebimento total</small>
        </article>
        <article className="metric-card metric-card-green">
          <div className="metric-top">Recebidas</div>
          <b className="metric-value">
            {pageMeta.summary?.receivedCount??items.filter((item) => item.status === "received").length}
          </b>
          <small>Compras concluídas</small>
        </article>
      </section>
      {error && (
        <div className="inline-error" role="alert">
          {error} <button onClick={load}>Tentar de novo</button>
        </div>
      )}
      <section className="panel data-panel">
        <div className="data-toolbar">
          <b>Pedidos de compra</b>
          <span className="cell-muted">{pageMeta.total} registros</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Compra</th>
                <th>Fornecedor</th>
                <th>Previsão</th>
                <th>Itens</th>
                <th>Total</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((purchase) => (
                <tr key={purchase.id}>
                  <td>
                    <span className="id-cell">{purchase.id}</span>
                  </td>
                  <td>
                    <b className="cell-primary">{purchase.supplier}</b>
                  </td>
                  <td className="cell-muted">{date(purchase.expectedDate)}</td>
                  <td>{purchase.pieces}</td>
                  <td>
                    <b className="cell-money">{money(purchase.total)}</b>
                  </td>
                  <td>
                    <StatusPill
                      tone={
                        purchase.status === "received"
                          ? "success"
                          : purchase.status === "partially_received"
                            ? "warning"
                            : "blue"
                      }
                    >
                      {purchaseStatus(purchase.status)}
                    </StatusPill>
                  </td>
                  <td className="row-actions purchase-actions">
                    {purchase.status === "draft" && (
                      <>
                        <button
                          className="row-edit"
                          onClick={async () => {
                            try {
                              setEditing((await api(`/purchases/${purchase.id}`)).item);
                            } catch (err) {
                              onNotify(err.message);
                            }
                          }}
                        >
                          Editar
                        </button>
                        <button
                          className="row-edit"
                          onClick={() => approve(purchase)}
                        >
                          <Check size={13} /> Aprovar
                        </button>
                      </>
                    )}
                    {["approved", "partially_received"].includes(
                      purchase.status,
                    ) && (
                      <button
                        className="row-edit"
                        onClick={() => setReceiving(purchase)}
                      >
                        <Truck size={13} /> Receber
                      </button>
                    )}
                    {["draft", "approved"].includes(purchase.status) && (
                      <button
                        className="row-edit"
                        onClick={() => cancelPurchase(purchase)}
                      >
                        Cancelar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!loading && items.length === 0 && (
                <tr>
                  <td className="empty-state" colSpan="7">
                    Nenhuma compra cadastrada.
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td className="empty-state" colSpan="7">
                    Carregando compras…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-bottom"><span>{pageMeta.total===0?"Nenhuma compra":`Exibindo ${(page-1)*pageMeta.pageSize+1}–${Math.min(page*pageMeta.pageSize,pageMeta.total)} de ${pageMeta.total}`}</span><div><button className="icon-button" disabled={page<=1} onClick={()=>setPage(value=>value-1)} aria-label="Página anterior"><ChevronLeft size={16}/></button><span>Página {page} de {Math.max(1,Math.ceil(pageMeta.total/pageMeta.pageSize))}</span><button className="icon-button" disabled={page>=Math.ceil(pageMeta.total/pageMeta.pageSize)} onClick={()=>setPage(value=>value+1)} aria-label="Próxima página"><ChevronRight size={16}/></button></div></div>
      </section>
      {(creating || editing) && (
        <PurchaseDialog
          purchase={editing}
          suppliers={suppliers}
          materials={materials}
          onSave={save}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
        />
      )}
      {receiving && (
        <ReceivePurchaseDialog
          purchase={receiving}
          onReceive={receive}
          onClose={() => setReceiving(null)}
        />
      )}
    </>
  );
}

function purchaseStatus(status) {
  return (
    {
      draft: "Rascunho",
      approved: "Aprovada",
      partially_received: "Recebimento parcial",
      received: "Recebida",
    }[status] ?? status
  );
}
