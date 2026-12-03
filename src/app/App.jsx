import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { canAccess } from "../domain/permissions.js";
import { progressForStage } from "../domain/production.js";
import { MODULES, NAVIGATION } from "../features/erp/module-config.js";
import { api } from "../lib/api-client.js";
import { Sidebar } from "../components/layout/Sidebar.jsx";
import { Topbar } from "../components/layout/Topbar.jsx";
import { Dashboard } from "../features/dashboard/Dashboard.jsx";
import { RecordDialog } from "../features/erp/RecordDialog.jsx";
const DataPage = lazy(() =>
  import("../features/erp/DataPage.jsx").then((module) => ({
    default: module.DataPage,
  })),
);
const PurchasesPage = lazy(() =>
  import("../features/purchases/PurchasesPage.jsx").then((module) => ({
    default: module.PurchasesPage,
  })),
);
const FinancePage = lazy(() =>
  import("../features/finance/FinancePage.jsx").then((module) => ({
    default: module.FinancePage,
  })),
);
const CustomersPage = lazy(() =>
  import("../features/customers/CustomersPage.jsx").then((module) => ({
    default: module.CustomersPage,
  })),
);
const ProductSpecificationsDialog = lazy(() =>
  import("../features/erp/ProductSpecificationsDialog.jsx").then((module) => ({
    default: module.ProductSpecificationsDialog,
  })),
);
const InventoryMovementDialog = lazy(() =>
  import("../features/erp/InventoryMovementDialog.jsx").then((module) => ({
    default: module.InventoryMovementDialog,
  })),
);
const ProductionPage = lazy(() =>
  import("../features/production/ProductionPage.jsx").then((module) => ({
    default: module.ProductionPage,
  })),
);
const SalesOrdersPage = lazy(() =>
  import("../features/orders/SalesOrdersPage.jsx").then((module) => ({
    default: module.SalesOrdersPage,
  })),
);
const FacadesPage = lazy(() =>
  import("../features/facades/FacadesPage.jsx").then((module) => ({
    default: module.FacadesPage,
  })),
);
const ProductProfitabilityPage = lazy(() => import("../features/reports/ProductProfitabilityPage.jsx").then((module) => ({ default: module.ProductProfitabilityPage })));
const PlansPage = lazy(() => import("../features/plans/PlansPage.jsx").then((module) => ({ default: module.PlansPage })));
const SupportPage = lazy(() => import("../features/support/SupportPage.jsx").then((module) => ({ default: module.SupportPage })));
const ReportsPage = lazy(() => import("../features/reports/ReportsPage.jsx").then((module) => ({ default: module.ReportsPage })));
const AuditPage = lazy(() => import("../features/audit/AuditPage.jsx").then((module) => ({ default: module.AuditPage })));
import { LoginPage } from "../features/auth/LoginPage.jsx";
import { Toast } from "../components/ui/Toast.jsx";

const EMPTY_RECORDS = {
  products: [],
  materials: [],
  production: [],
  workOrders: [],
  suppliers: [],
  orders: [],
  users: [],
  payables: [],
  receivables: [],
};
const COLLECTION_PATHS = {
  users: "/users",
  ...Object.fromEntries(
    Object.values(MODULES).map((module) => [
      module.collection,
      `/${module.collection}`,
    ]),
  ),
};

export function App() {
  const [user, setUser] = useState(undefined);
  const [view, setView] = useState("dashboard");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState(null);
  const [movementMaterial, setMovementMaterial] = useState(null);
  const [productForSpecifications, setProductForSpecifications] =
    useState(null);
  const [toast, setToast] = useState("");
  const [records, setRecords] = useState(EMPTY_RECORDS);
  const [busy, setBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [dataError, setDataError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [legalConfig,setLegalConfig]=useState(null);
  const [billingActive,setBillingActive]=useState(false);
  const [billing,setBilling]=useState(null);
  const [changingPassword,setChangingPassword]=useState(false);

  const role = user?.role;
  const planCode = billing?.planCode;
  const module = MODULES[view];
  const activeLabel =
    NAVIGATION.find((item) => item.id === view)?.label ?? "Visão geral";
  const notify = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 3000);
  }, []);
  const onBillingActivated = useCallback(() => {
    if (billingActive) return;
    setBillingActive(true);
    api("/billing/status").then(({item})=>setBilling(item)).catch(()=>{});
    setView("dashboard");
  }, [billingActive]);

  const loadRecords = useCallback(async (currentUser, activePlanCode) => {
    if (!currentUser) return;
    const effectivePlan = activePlanCode ?? planCode;
    const visible = Object.values(MODULES).filter(
      (item) =>
        Boolean(item.collection) &&
        item.collection !== "production" &&
        item.collection !== "orders" &&
        canAccess(currentUser.role, item.collection, effectivePlan),
    );
    const requests = visible.map((item) => ({
      key: item.collection,
      path: COLLECTION_PATHS[item.collection],
      run: () => api(COLLECTION_PATHS[item.collection]),
    }));
    if (canAccess(currentUser.role, "finance", effectivePlan)) {
      requests.push(
        { key: "payables", path: "/finance/payable", run: () => api("/finance/payable") },
        { key: "receivables", path: "/finance/receivable", run: () => api("/finance/receivable") },
      );
    }
    if (canAccess(currentUser.role, "orders", effectivePlan)) {
      requests.push(
        { key: "orders", path: "/sales-orders", run: () => api("/sales-orders") },
      );
    }
    if (canAccess(currentUser.role, "production", effectivePlan)) {
      requests.push(
        { key: "workOrders", path: "/production-orders", run: () => api("/production-orders") },
      );
    }
    const settled = await Promise.all(requests.map(async (request) => {
      try {
        const response = await request.run();
        return { key: request.key, items: response.items };
      } catch (error) {
        return { key: request.key, path: request.path, error: error.message };
      }
    }));
    const succeeded = settled.filter((result) => !result.error);
    const failed = settled.filter((result) => result.error);
    setRecords((current) => ({
      ...current,
      ...Object.fromEntries(succeeded.map(({ key, items }) => [key, items])),
    }));
    setDataError(failed.map(({ path, error }) => `${path}: ${error}`).join(" · "));
  }, []);

  useEffect(() => {
    api("/public/config").then(({item})=>setLegalConfig(item)).catch(()=>{});
    api("/auth/me")
      .then(async({ user: currentUser }) => {
        const {item:subscription}=await api("/billing/status");
        setBilling(subscription);
        setBillingActive(subscription.status==="active");
        if(subscription.status!=="active")setView("support");
        setUser(currentUser);
      })
      .catch(() => setUser(null));
  }, []);

  useEffect(() => {
    if (user && billingActive) loadRecords(user, billing?.planCode);
  }, [user, billingActive, billing?.planCode, loadRecords]);

  const changeView = (next) => {
    if (!billingActive && !["support","plans"].includes(next))
      return notify("Regularize a assinatura ou use Suporte e dados para exportar e solicitar atendimento.");
    if (!canAccess(role, next, billing?.planCode))
      return notify("Seu perfil ou plano não tem acesso a essa área.");
    setView(next);
    setQuery("");
    setMenuOpen(false);
  };

  const handleLogin = async (credentials) => {
    setBusy(true);
    setAuthError("");
    try {
      const response = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify(credentials),
      });
      setUser(response.user);
      const {item:subscription}=await api("/billing/status");
      setBilling(subscription);
      setBillingActive(subscription.status==="active");
      setView(subscription.status==="active"?"dashboard":"support");
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (credentials) => {
    setBusy(true);
    setAuthError("");
    try {
      const response = await api("/auth/register", {
        method: "POST",
        body: JSON.stringify(credentials),
      });
      setUser(response.user);
      setBilling(response.billing ?? null);
      setBillingActive(false);
      setView("plans");
    } catch (error) {
      setAuthError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      /* Clear the local view even if the session has expired. */
    }
    setUser(null);
    setBilling(null);
    setBillingActive(false);
    setRecords(EMPTY_RECORDS);
    setView("dashboard");
    setQuery("");
  };

  const saveRecord = async (values) => {
    const collection = module.collection;
    const isUser = view === "users";
    const path = isUser
      ? `/users${dialog.record ? `/${dialog.record.id}` : ""}`
      : `${COLLECTION_PATHS[collection]}${dialog.record ? `/${dialog.record.id}` : ""}`;
    const method = dialog.record ? "PATCH" : "POST";
    const payload = isUser
      ? { ...values, active: values.status === "Ativo" }
      : values;
    try {
      await api(path, { method, body: JSON.stringify(payload) });
      setDialog(null);
      await loadRecords(user);
      notify(
        dialog.record ? "Alterações salvas." : `${module.singular} cadastrado.`,
      );
    } catch (error) {
      notify(error.message);
    }
  };

  const deleteRecord = async () => {
    if (!dialog?.record || !window.confirm(`Excluir este ${module.singular}?`))
      return;
    try {
      await api(
        `${view === "users" ? "/users" : COLLECTION_PATHS[module.collection]}/${dialog.record.id}`,
        { method: "DELETE" },
      );
      setDialog(null);
      await loadRecords(user);
      notify(`${module.singular} removido.`);
    } catch (error) {
      notify(error.message);
    }
  };

  const saveMovement = async (movement) => {
    try {
      const { item } = await api(
        `/inventory/${movementMaterial.id}/movements`,
        {
          method: "POST",
          body: JSON.stringify(movement),
        },
      );
      setMovementMaterial(null);
      await loadRecords(user);
      notify(
        `Movimentação registrada. Saldo: ${item.balance} ${movementMaterial.unit}.`,
      );
    } catch (error) {
      notify(error.message);
    }
  };

  const exportCsv = async () => {
    let items = records[module.collection] ?? [];
    if(module?.collection&&!['production','orders'].includes(module.collection)){
      try{
        const path=COLLECTION_PATHS[module.collection];const params=new URLSearchParams({page:"1",pageSize:"100"});
        const first=await api(`${path}?${params}`);items=[...first.items];
        for(let page=2;page<=Math.ceil(first.total/first.pageSize);page++){
          const next=await api(`${path}?${new URLSearchParams({page:String(page),pageSize:String(first.pageSize)})}`);items.push(...next.items);
        }
      }catch(error){notify(`Não foi possível completar a exportação: ${error.message}`);return}
    }
    const rows = [
      module.columns.map(([, label]) => label),
      ...items.map((row) =>
        module.columns.map(([key]) =>
          key === "profit"
            ? Number(row.total || 0) - Number(row.cost || 0)
            : (row[key] ?? ""),
        ),
      ),
    ];
    const csv = rows
      .map((row) =>
        row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";"),
      )
      .join("\r\n");
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    anchor.download = `ponto-${view}-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
    notify("Arquivo CSV exportado.");
  };

  if (user === undefined)
    return (
      <div className="boot-screen">
        <span className="boot-brand">
          PONTO<span>.</span>
        </span>
        <p>Carregando…</p>
      </div>
    );
  if (user === null)
    return (
      <>
        <LoginPage
          onLogin={handleLogin}
          onRegister={handleRegister}
          error={authError}
          busy={busy}
          legalConfig={legalConfig}
        />
        {toast && <Toast>{toast}</Toast>}
      </>
    );

  const dashboardData = summarize(records);
  return (
    <div className="app-shell min-h-screen bg-paper text-ink">
      <Sidebar
        active={view}
        role={role}
        planCode={billing?.planCode}
        user={user}
        onNavigate={changeView}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        onLogout={handleLogout}
      />
      <div className="main-column">
        <Topbar
          activeLabel={activeLabel}
          role={role}
          user={user}
          query={query}
          searchEnabled={
            ![
              "dashboard",
              "reports",
              "purchases",
              "finance",
              "customers",
              "production",
              "orders",
              "facades",
              "profitability",
              "plans",
              "support",
            ].includes(view)
          }
          onMenu={() => setMenuOpen((open) => !open)}
          onLogout={handleLogout}
          onChangePassword={() => setChangingPassword(true)}
          onRefresh={() => {
            if (["purchases", "finance", "customers", "production", "orders", "facades"].includes(view)) window.dispatchEvent(new Event("erp:refresh"));
            loadRecords(user, billing?.planCode);
          }}
          onSearch={setQuery}
        />
        <main className="page-content">
          {dataError && view!=="support" && (
            <div className="inline-error" role="alert">
              {dataError}{" "}
              <button onClick={() => loadRecords(user)}>Tentar de novo</button>
            </div>
          )}
          {view === "dashboard" ? (
            <Dashboard
              data={dashboardData}
              user={user}
              onNavigate={changeView}
            />
          ) : view === "purchases" ? (
            <Suspense
              fallback={<p className="empty-state">Carregando compras…</p>}
            >
              <PurchasesPage onNotify={notify} onChanged={() => loadRecords(user)} />
            </Suspense>
          ) : view === "finance" ? (
            <Suspense
              fallback={<p className="empty-state">Carregando financeiro…</p>}
            >
              <FinancePage onNotify={notify} onChanged={() => loadRecords(user)} />
            </Suspense>
          ) : view === "customers" ? (
            <Suspense
              fallback={<p className="empty-state">Carregando clientes…</p>}
            >
              <CustomersPage onNotify={notify} />
            </Suspense>
          ) : view === "production" ? (
            <Suspense
              fallback={<p className="empty-state">Carregando produção…</p>}
            >
              <ProductionPage onNotify={notify} onChanged={() => loadRecords(user)} />
            </Suspense>
          ) : view === "orders" ? (
            <Suspense fallback={<p className="empty-state">Carregando pedidos…</p>}>
              <SalesOrdersPage products={records.products} onNotify={notify} onChanged={() => loadRecords(user)} />
            </Suspense>
          ) : view === "facades" ? (
            <Suspense fallback={<p className="empty-state">Carregando facções…</p>}>
              <FacadesPage onNotify={notify} onChanged={() => loadRecords(user)} />
            </Suspense>
          ) : view === "profitability" ? (
            <Suspense fallback={<p className="empty-state">Carregando rentabilidade…</p>}><ProductProfitabilityPage /></Suspense>
          ) : view === "reports" ? (
            <Suspense fallback={<p className="empty-state">Carregando relatórios…</p>}><ReportsPage /></Suspense>
          ) : view === "audit" ? (
            <Suspense fallback={<p className="empty-state">Carregando auditoria…</p>}><AuditPage query={query} /></Suspense>
          ) : view === "plans" ? (
            <Suspense fallback={<p className="empty-state">Carregando planos…</p>}><PlansPage onNotify={notify} onActivated={onBillingActivated} legalConfig={legalConfig}/></Suspense>
          ) : view === "support" ? (
            <Suspense fallback={<p className="empty-state">Carregando suporte…</p>}><SupportPage user={user} onNotify={notify} legalConfig={legalConfig}/></Suspense>
          ) : (
            <Suspense fallback={<p className="empty-state">Carregando módulo…</p>}>
              <DataPage
                view={view}
                records={
                  view === "reports"
                    ? records
                    : (records[module?.collection] ?? [])
                }
                onCreate={() => setDialog({ record: null })}
                onEdit={(record) => setDialog({ record })}
                onExport={exportCsv}
                query={query}
                onMovement={setMovementMaterial}
                onConfigure={setProductForSpecifications}
              />
            </Suspense>
          )}
        </main>
      </div>
      {dialog && module && (
        <RecordDialog
          key={`${view}-${dialog.record?.id ?? "new"}`}
          module={module}
          record={dialog.record}
          onSave={saveRecord}
          onDelete={deleteRecord}
          onClose={() => setDialog(null)}
        />
      )}
      {movementMaterial && (
        <Suspense fallback={null}>
          <InventoryMovementDialog
            material={movementMaterial}
            onSave={saveMovement}
            onClose={() => setMovementMaterial(null)}
          />
        </Suspense>
      )}
      {productForSpecifications && (
        <Suspense fallback={null}>
          <ProductSpecificationsDialog
            product={productForSpecifications}
            onNotify={notify}
            onClose={() => setProductForSpecifications(null)}
          />
        </Suspense>
      )}
      {changingPassword && (
        <ChangePasswordDialog
          onClose={() => setChangingPassword(false)}
          onSave={async (currentPassword, newPassword) => {
            try {
              await api("/auth/change-password", {
                method: "POST",
                body: JSON.stringify({ currentPassword, newPassword }),
              });
              setChangingPassword(false);
              notify("Senha alterada com sucesso.");
            } catch (error) {
              notify(error.message);
            }
          }}
        />
      )}
      {toast && <Toast>{toast}</Toast>}
    </div>
  );
}

function ChangePasswordDialog({ onSave, onClose }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const submit = (event) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError("A confirmação da nova senha não confere.");
      return;
    }
    setError("");
    onSave(currentPassword, newPassword);
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="dialog" role="dialog" aria-modal="true">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">CONTA</p>
            <h2>Alterar senha</h2>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">×</button>
        </div>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label className="form-field customer-wide">
              <span>Senha atual</span>
              <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required autoComplete="current-password" />
            </label>
            <label className="form-field">
              <span>Nova senha (mín. 12 caracteres)</span>
              <input type="password" minLength={12} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required autoComplete="new-password" />
            </label>
            <label className="form-field">
              <span>Confirmar nova senha</span>
              <input type="password" minLength={12} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" />
            </label>
          </div>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <span />
            <button type="button" className="button button-outline" onClick={onClose}>Cancelar</button>
            <button type="submit" className="button button-primary">Salvar senha</button>
          </div>
        </form>
      </section>
    </div>
  );
}

function summarize(records) {
  const orders = (records.orders ?? []).map((order) => ({
    ...order,
    client: order.customer ?? order.client,
    date: order.orderDate ?? order.date,
    items: order.quantity ?? order.items,
    productionPending: Number(order.productionQuantity ?? 0) > 0,
    status: ({ draft: "Rascunho", confirmed: "Confirmado", partially_delivered: "Entrega parcial", delivered: "Entregue", cancelled: "Cancelado" })[order.status] ?? order.status,
  }));
  const production = (records.workOrders ?? [])
    .filter((order) => !["completed", "cancelled"].includes(order.status))
    .map((order) => ({
      ...order,
      quantity: order.plannedQuantity,
      due: order.dueDate,
      progress: order.stagePosition && order.stageCount > 1
        ? Math.round(((order.stagePosition - 1) / (order.stageCount - 1)) * 100)
        : progressForStage(order.stage),
    }));
  const materials = records.materials ?? [];
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const monthOrders = orders.filter((order) => {
    const orderDate = new Date(`${order.date}T12:00:00`);
    return (
      ["Confirmado", "Entrega parcial", "Entregue"].includes(order.status) &&
      orderDate.getFullYear() === today.getFullYear() &&
      orderDate.getMonth() === today.getMonth()
    );
  });
  const totalPieces = production.reduce(
    (sum, lot) => sum + Number(lot.quantity),
    0,
  );
  const progressValue = production.reduce(
    (sum, lot) =>
      sum + (Number(lot.quantity) * progressForStage(lot.stage)) / 100,
    0,
  );
  return {
    orders,
    production: production.map((lot) => ({
      ...lot,
      progress: lot.progress,
    })),
    materials,
    activeOrders: orders.filter((order) => !["Entregue", "Cancelado"].includes(order.status)).length,
    waitingProduction: orders.filter(
      (order) => order.productionPending || ["Aguardando produção", "Rascunho", "Confirmado"].includes(order.status),
    ).length,
    overdueOrders: production.filter(
      (lot) => lot.stage !== "Concluída" && lot.due < todayIso,
    ).length,
    productionProgress: totalPieces
      ? Math.round((progressValue / totalPieces) * 100)
      : 0,
    lowStock: materials.filter((item) => item.quantity <= item.minimum).length,
    productionLots: production.length,
    revenue: monthOrders.reduce(
      (sum, order) => sum + Number(order.total || 0),
      0,
    ),
    monthlyMargin: monthOrders.filter(order=>order.costComplete).reduce((sum,order)=>sum+Number(order.estimatedProfit||0),0),
    ordersWithCost: monthOrders.filter(order=>order.costComplete).length,
    payableBalance: (records.payables ?? []).reduce(
      (sum, entry) => sum + Number(entry.balance || 0),
      0,
    ),
    receivableBalance: (records.receivables ?? []).reduce(
      (sum, entry) => sum + Number(entry.balance || 0),
      0,
    ),
    overdueFinancial: (records.payables ?? []).filter(
      (entry) => entry.status === "Atrasado",
    ).length,
  };
}
