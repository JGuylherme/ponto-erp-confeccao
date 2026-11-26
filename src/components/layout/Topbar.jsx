import { KeyRound, LogOut, Menu, RefreshCw, Search } from "lucide-react";
import { ROLES } from "../../domain/permissions.js";

export function Topbar({
  activeLabel,
  role,
  user,
  query,
  searchEnabled,
  onMenu,
  onLogout,
  onRefresh,
  onSearch,
  onChangePassword,
}) {
  const today = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());

  return (
    <header className="topbar">
      <div className="topbar-title">
        <button
          className="mobile-menu"
          onClick={onMenu}
          aria-label="Abrir menu"
        >
          <Menu size={20} />
        </button>
        <div>
          <p>
            <span>Ponto</span>
            <i>/</i>
            {activeLabel}
          </p>
          <small>{today}</small>
        </div>
      </div>
      <div className="topbar-actions">
        {searchEnabled && (
          <label className="global-search">
            <Search size={16} />
            <input
              placeholder="Buscar nesta lista"
              aria-label="Buscar nesta lista"
              value={query}
              onChange={(event) => onSearch(event.target.value)}
            />
          </label>
        )}
        <button
          className="icon-button"
          onClick={onRefresh}
          aria-label="Atualizar dados"
          title="Atualizar"
        >
          <RefreshCw size={17} />
        </button>
        <span className="topbar-divider" />
        <div className="profile-button">
          <span className="avatar">{initials(user?.name)}</span>
          <span>
            <b>{user?.name}</b>
            <small>{ROLES[role]?.label}</small>
          </span>
        </div>
        <button
          className="icon-button"
          onClick={onChangePassword}
          aria-label="Alterar senha"
          title="Alterar senha"
        >
          <KeyRound size={17} />
        </button>
        <button
          className="topbar-logout"
          onClick={onLogout}
          aria-label="Sair da conta"
          title="Sair"
        >
          <LogOut size={17} />
        </button>
      </div>
    </header>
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
