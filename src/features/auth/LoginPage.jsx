import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { api } from "../../lib/api-client.js";
import { PolicyDialog } from "./PolicyDialog.jsx";

export function LoginPage({ onLogin, onRegister, error, busy, legalConfig }) {
  const [mode, setMode] = useState("login"); // login | register | forgot | reset
  const registering = mode === "register";
  const [showPassword, setShowPassword] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetInfo, setResetInfo] = useState("");
  const [resetError, setResetError] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const [planCode,setPlanCode]=useState("professional");
  const [referralCode,setReferralCode]=useState("");
  const [acceptedTerms,setAcceptedTerms]=useState(false);
  const [acceptedPrivacy,setAcceptedPrivacy]=useState(false);
  const [policy,setPolicy]=useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setResetError("");
    setResetInfo("");
    if (mode === "register") {
      onRegister({ companyName, name, email, password, planCode, referralCode, acceptedTerms, acceptedPrivacy });
    } else if (mode === "forgot") {
      setResetBusy(true);
      try {
        const res = await api("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) });
        if (res.devResetToken) setResetToken(res.devResetToken);
        setResetInfo(res.devResetToken ? `${res.message} Token (ambiente local): ${res.devResetToken}` : res.message);
        setMode("reset");
      } catch (err) {
        setResetError(err.message);
      } finally {
        setResetBusy(false);
      }
    } else if (mode === "reset") {
      setResetBusy(true);
      try {
        await api("/auth/reset-password", { method: "POST", body: JSON.stringify({ token: resetToken, newPassword: password }) });
        setResetInfo("Senha redefinida com sucesso. Entre com sua nova senha.");
        setPassword("");
        setResetToken("");
        setMode("login");
      } catch (err) {
        setResetError(err.message);
      } finally {
        setResetBusy(false);
      }
    } else {
      onLogin({ email, password });
    }
  };

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="login-intro">
          <a className="brand" href="#inicio">
            PONTO<span>.</span>
          </a>
          <div>
            <p className="login-overline">GESTÃO DA CONFECÇÃO</p>
            <h1>
              Pedidos, estoque
              <br />e produção.
            </h1>
          </div>
          <p className="login-intro-note">Acesso da equipe</p>
        </div>
        <div className="login-form-side">
          <div className="login-form-wrap">
            <h2>
              {mode === "register"
                ? "Criar conta"
                : mode === "forgot"
                  ? "Recuperar senha"
                  : mode === "reset"
                    ? "Redefinir senha"
                    : "Entrar"}
            </h2>
            <p className="login-help">
              {mode === "register"
                ? "Cadastre sua confecção para começar."
                : mode === "forgot"
                  ? "Informe o e-mail da sua conta para gerar o token de redefinição."
                  : mode === "reset"
                    ? "Informe o token recebido e defina uma nova senha com pelo menos 12 caracteres."
                    : "Use o e-mail e a senha da sua conta."}
            </p>
            <form onSubmit={submit} className="login-form">
              {registering && (
                <>
                  <label className="form-field">
                    <span>Nome da confecção</span>
                    <input
                      type="text"
                      autoComplete="organization"
                      value={companyName}
                      onChange={(event) => setCompanyName(event.target.value)}
                      required
                      maxLength={120}
                    />
                  </label>
                  <label className="form-field">
                    <span>Seu nome</span>
                    <input
                      type="text"
                      autoComplete="name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                      maxLength={80}
                    />
                  </label>
                  <label className="form-field"><span>Plano</span><select value={planCode} onChange={event=>setPlanCode(event.target.value)}>{(legalConfig?.plans??[{code:"essential",name:"Essencial",monthly:99.9,setup:250},{code:"professional",name:"Profissional",monthly:149.9,setup:500},{code:"enterprise",name:"Empresarial",monthly:249.9,setup:1200}]).map(plan=><option key={plan.code} value={plan.code}>{plan.name} · R$ {plan.monthly.toFixed(2).replace(".",",")} / mês · implantação R$ {plan.setup.toLocaleString("pt-BR")}</option>)}</select></label>
                  <label className="form-field"><span>Código do representante (opcional)</span><input value={referralCode} onChange={event=>setReferralCode(event.target.value)} maxLength={32}/></label>
                </>
              )}
              {mode !== "reset" && (
                <label className="form-field">
                  <span>E-mail</span>
                  <input
                    type="email"
                    autoComplete="username"
                    placeholder="voce@empresa.com.br"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    autoFocus
                  />
                </label>
              )}
              {mode === "reset" && (
                <label className="form-field">
                  <span>Token de redefinição</span>
                  <input
                    type="text"
                    value={resetToken}
                    onChange={(event) => setResetToken(event.target.value)}
                    required
                    autoFocus
                  />
                </label>
              )}
              {mode !== "forgot" && (
                <label className="form-field">
                  <span>{mode === "reset" ? "Nova senha" : "Senha"}</span>
                  <div className="password-field">
                    <input
                      type={showPassword ? "text" : "password"}
                      placeholder="Senha"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      minLength={mode === "register" || mode === "reset" ? 12 : undefined}
                      autoComplete={
                        mode === "register" || mode === "reset" ? "new-password" : "current-password"
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={
                        showPassword ? "Ocultar senha" : "Mostrar senha"
                      }
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </label>
              )}
              {(resetError || error) && (
                <p className="login-error" role="alert">
                  {resetError || error}
                </p>
              )}
              {resetInfo && (
                <p className="login-note" role="status">
                  {resetInfo}
                </p>
              )}
              {registering && (
                <><p className="login-note">Use pelo menos 12 caracteres na senha. A conta será ativada após a confirmação da implantação e da primeira mensalidade.</p><label className="policy-consent"><input type="checkbox" required checked={acceptedTerms} onChange={event=>setAcceptedTerms(event.target.checked)}/><span>Li e aceito os <button type="button" onClick={()=>setPolicy("terms")}>Termos de Uso</button>.</span></label><label className="policy-consent"><input type="checkbox" required checked={acceptedPrivacy} onChange={event=>setAcceptedPrivacy(event.target.checked)}/><span>Li a <button type="button" onClick={()=>setPolicy("privacy")}>Política de Privacidade e Dados</button>.</span></label></>
              )}
              <button
                className="button button-primary login-submit"
                disabled={busy || resetBusy}
              >
                {busy || resetBusy
                  ? "Aguarde…"
                  : mode === "register"
                    ? "Criar conta"
                    : mode === "forgot"
                      ? "Enviar token"
                      : mode === "reset"
                        ? "Redefinir senha"
                        : "Entrar na conta"}
              </button>
            </form>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="auth-switch"
                onClick={() => {
                  setResetError("");
                  setResetInfo("");
                  setMode(registering ? "login" : "register");
                }}
              >
                {registering ? "Já tem uma conta? Entrar" : "Criar conta da confecção"}
              </button>
              <button
                type="button"
                className="auth-switch"
                onClick={() => {
                  setResetError("");
                  setResetInfo("");
                  setMode(mode === "forgot" || mode === "reset" ? "login" : "forgot");
                }}
              >
                {mode === "forgot" || mode === "reset" ? "Voltar ao login" : "Esqueci minha senha"}
              </button>
            </div>
          </div>
          <div className="login-copyright">
            © {new Date().getFullYear()} Ponto · <button type="button" onClick={()=>setPolicy("privacy")}>Privacidade</button> · <button type="button" onClick={()=>setPolicy("terms")}>Termos</button>
          </div>
        </div>
      </section>
      {policy&&<PolicyDialog kind={policy} config={legalConfig} onClose={()=>setPolicy(null)}/>}
    </main>
  );
}
