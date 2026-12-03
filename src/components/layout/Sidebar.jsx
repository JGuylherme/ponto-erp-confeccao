import {
  Boxes,
  ChartNoAxesCombined,
  ContactRound,
  LayoutDashboard,
  LogOut,
  LifeBuoy,
  PanelsTopLeft,
  ShoppingCart,
  ShoppingBag,
  Scissors,
  ShieldCheck,
  Tag,
  Truck,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import { NAVIGATION } from "../../features/erp/module-config.js";
import { ROLES, canAccess } from "../../domain/permissions.js";

const icons = {
  LayoutDashboard,
  ShoppingBag,
  Scissors,
  ShieldCheck,
  ShoppingCart,
  PanelsTopLeft,
  Tag,
  Boxes,
  Truck,
  ChartNoAxesCombined,
  ContactRound,
  UsersRound,
  Wallet,
  LifeBuoy,
};

export function Sidebar({
  active,
  role,
  planCode,
  user,
  onNavigate,
  open,
  onClose,
  onLogout,
}) {
  return (
    <>
      <button
        className={`mobile-scrim ${open ? "visible" : ""}`}
        aria-label="Fechar menu"
        onClick={onClose}
      />
      <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <a className="brand" href="#inicio" aria-label="Ponto, início">
            PONTO<span>.</span>
          </a>
          <button
            className="sidebar-close"
            onClick={onClose}
            aria-label="Fechar menu"
          >
            <X size={18} />
          </button>
        </div>
        <div className="company-label" title={user?.companyName}>
          {user?.companyName ?? "ERP PARA CONFECÇÕES"}
        </div>
        <p className="nav-caption">MENU</p>
        <nav className="side-nav">
          {NAVIGATION.filter(
            (item) =>
              canAccess(role, item.id, planCode) && (!item.ownerOnly || role === "owner"),
          ).map((item) => {
            const Icon = icons[item.icon];
            return (
              <button
                key={item.id}
                className={`nav-item ${active === item.id ? "active" : ""}`}
                onClick={() => onNavigate(item.id)}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-menu">
            <span className="avatar">{initials(user?.name)}</span>
            <span className="user-details">
              <b>{user?.name}</b>
              <small>{ROLES[role]?.label}</small>
            </span>
            <button
              className="logout-button"
              onClick={onLogout}
              aria-label="Sair da conta"
              title="Sair"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}

function initials(name = "") {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}
