import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { hasAccess } from "../domain/access.js";
import { hashPassword } from "../application/auth-service.js";
import { COLLECTIONS } from "../application/record-service.js";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";

const SESSION_COOKIE = "ponto_session";

export function createHttpApp({
  database,
  auth,
  records,
  inventory,
  purchases,
  finance,
  customers,
  productSpecs,
  productionOrders,
  salesOrders,
  facades,
  suppliers,
  productProfitability,
  representatives,
  employees,
  productionWorkflow,
  analytics,
  billing,
  files,
  support,
}) {
  const app = express();
  const attempts = new Map();
  if (process.env.TRUST_PROXY_HOPS) app.set("trust proxy", Math.max(1, Number(process.env.TRUST_PROXY_HOPS) || 1));
  const tooManyAttempts = (key, limit) => {
    const now = Date.now();
    const bucket = attempts.get(key) ?? { count: 0, until: now + 60_000 };
    if (now >= bucket.until) {
      bucket.count = 0;
      bucket.until = now + 60_000;
    }
    bucket.count += 1;
    attempts.set(key, bucket);
    if (attempts.size > 5000) for (const [attemptKey, value] of attempts) if (now >= value.until) attempts.delete(attemptKey);
    return bucket.count > limit;
  };
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(express.json({ limit: "8mb" }));
  app.use(cookieParser());
  app.use("/api", (request, response, next) => {
    if (request.path !== "/health" && tooManyAttempts(`api:${request.ip}`, 240)) {
      return response.status(429).json({ error: "Muitas requisições. Aguarde um minuto." });
    }
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) &&
      request.path !== "/webhooks/asaas"
    ) {
      const origin = request.get("origin");
      const host = request.get("host");
      if (origin && host) {
        try {
          if (new URL(origin).host !== host) {
            return response.status(403).json({ error: "Origem não autorizada." });
          }
        } catch {
          return response.status(403).json({ error: "Origem inválida." });
        }
      }
    }
    if (
      request.path.startsWith("/auth") ||
      request.path.startsWith("/users") ||
      request.path === "/audit" ||
      request.path.startsWith("/finance") ||
      request.path.startsWith("/account")
    ) {
      response.set("Cache-Control", "private, no-store");
    }
    next();
  });
  if (process.env.NODE_ENV === "production") {
    const webRoot=resolve(dirname(fileURLToPath(import.meta.url)),"../../dist");
    app.use(express.static(webRoot,{index:false,maxAge:"1h",etag:true}));
  }

  app.get("/api/health", (_request, response) =>
    response.json({ status: database.open ? "ok" : "error", app: "ponto", database: database.open ? "connected" : "disconnected", uptimeSeconds: Math.floor(process.uptime()) }),
  );
  app.get("/api/public/config",(_request,response)=>response.json({item:billing.publicConfig()}));

  app.post("/api/webhooks/asaas",(request,response)=>{
    try{return response.json(billing.receiveWebhook(request.get("asaas-access-token"),request.body));}
    catch(error){return response.status(error.status??400).json({error:error.message});}
  });

  app.post("/api/auth/register", (request, response) => {
    const { companyName, name, email, password, planCode, referralCode, acceptedTerms, acceptedPrivacy } = request.body ?? {};
    if (tooManyAttempts(`register:${request.ip}`, 5))
      return response
        .status(429)
        .json({ error: "Muitas tentativas. Aguarde um minuto." });
    if (
      typeof companyName !== "string" ||
      companyName.trim().length < 2 ||
      companyName.trim().length > 120 ||
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 80 ||
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 256
    )
      return response.status(400).json({
        error:
          "Informe empresa, nome, e-mail válido e senha com pelo menos 12 caracteres.",
      });
    try {
      billing.validateSignup({planCode,referralCode,acceptedTerms,acceptedPrivacy});
      const createAccount=database.transaction(()=>{
        const userId=auth.registerCompany({ companyName, name, email, password });
        const tenant=database.prepare("SELECT company_id FROM users WHERE id=?").get(userId);
        billing.configureSignup(tenant.company_id,userId,{planCode,referralCode,acceptedTerms,acceptedPrivacy});
        return {userId,companyId:tenant.company_id};
      });
      const {userId,companyId}=createAccount();
      const session = auth.login(email.trim(), password);
      response.cookie(SESSION_COOKIE, session.token, {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        expires: new Date(session.expiresAt),
        path: "/",
      });
      return response.status(201).json({ user: session.user, billing: billing.status(session.user.companyId) });
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        return response
          .status(409)
          .json({ error: "Já existe uma conta com esse e-mail." });
      return response.status(error.status??400).json({error:error.message||"Não foi possível criar a conta."});
    }
  });

  app.post("/api/auth/login", (request, response) => {
    if (tooManyAttempts(request.ip, 10))
      return response
        .status(429)
        .json({ error: "Muitas tentativas. Aguarde um minuto." });
    const { email, password } = request.body ?? {};
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      typeof password !== "string" ||
      password.length > 256
    )
      return response.status(400).json({ error: "Informe e-mail e senha." });
    const session = auth.login(email.trim(), password);
    if (!session)
      return response.status(401).json({ error: "E-mail ou senha inválidos." });
    attempts.delete(request.ip);
    response.cookie(SESSION_COOKIE, session.token, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      expires: new Date(session.expiresAt),
      path: "/",
    });
    return response.json({ user: session.user });
  });

  const requireUser = (request, response, next) => {
    request.user = auth.session(request.cookies[SESSION_COOKIE]);
    if (!request.user)
      return response
        .status(401)
        .json({ error: "Sessão expirada. Entre novamente." });
    const subscription=billing.status(request.user.companyId);
    request.subscription=subscription;
    const selfService = request.path.startsWith("/api/billing/") || request.path==="/api/auth/me" || request.path==="/api/auth/change-password" || request.path.startsWith("/api/account/") || request.path.startsWith("/api/support/");
    if(subscription.status!=="active"&&!selfService)
      return response.status(402).json({error:"Ative o plano da empresa para continuar.",code:"SUBSCRIPTION_REQUIRED",subscription});
    next();
  };
  const allowed = (request, area) => hasAccess(request.user.role, area, request.subscription?.planCode);

  app.get("/api/billing/status",requireUser,(request,response)=>response.json({item:billing.status(request.user.companyId)}));
  app.post("/api/billing/checkout",requireUser,async(request,response)=>{try{return response.json({item:await billing.createCheckout(request.user.companyId,request.user.id)});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.post("/api/billing/cancel",requireUser,async(request,response)=>{try{return response.json({item:await billing.cancel(request.user.companyId)});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.post("/api/billing/dev/activate",requireUser,(request,response)=>{try{return response.json({item:billing.devActivate(request.user.companyId,request.body?.kind)});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/account/export/catalog",requireUser,(request,response)=>{if(request.user.role!=="owner")return forbidden(response);return response.json({items:support.exportCatalog(request.user.companyId)});});
  app.get("/api/account/export.json",requireUser,(request,response)=>{if(request.user.role!=="owner")return forbidden(response);try{const data=support.export(request.user.companyId,request.user.id,"json");response.set("Cache-Control","private, no-store");response.set("Content-Disposition",`attachment; filename= Ponto-${request.user.companyId}-export.json`);return response.json(data);}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/account/export.csv",requireUser,(request,response)=>{if(request.user.role!=="owner")return forbidden(response);try{const text=support.export(request.user.companyId,request.user.id,"csv",String(request.query.table||""));response.set("Cache-Control","private, no-store");response.set("Content-Type","text/csv; charset=utf-8");response.set("Content-Disposition",`attachment; filename=${String(request.query.table).replace(/[^a-z0-9_-]/gi,"")||"dados"}.csv`);return response.send("\uFEFF"+text);}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/support/tickets",requireUser,(request,response)=>response.json({items:support.tickets(request.user.companyId)}));
  app.post("/api/support/tickets",requireUser,(request,response)=>{try{return response.status(201).json({item:support.createTicket(request.user.companyId,request.user.id,request.body)});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/support/tickets/:id",requireUser,(request,response)=>{const item=support.ticket(request.user.companyId,request.params.id);return item?response.json({item}):response.status(404).json({error:"Chamado não encontrado."});});
  app.post("/api/support/tickets/:id/messages",requireUser,(request,response)=>{try{const item=support.replyTicket(request.user.companyId,request.params.id,request.user.id,request.body?.body);return item?response.json({item}):response.status(404).json({error:"Chamado não encontrado."});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/support/privacy-requests",requireUser,(request,response)=>response.json({items:support.privacyRequests(request.user.companyId)}));
  app.post("/api/support/privacy-requests",requireUser,(request,response)=>{try{return response.status(201).json({item:{id:support.createPrivacyRequest(request.user.companyId,request.user.id,request.body)}});}catch(error){return response.status(error.status??400).json({error:error.message});}});

  const SUPPORT_COOKIE="ponto_support_session";
  const requireSupport=(request,response,next)=>{request.supportAdmin=support.adminSession(request.cookies[SUPPORT_COOKIE]);if(!request.supportAdmin)return response.status(401).json({error:"Acesso administrativo necessário."});next();};
  app.post("/api/support-admin/login",(request,response)=>{if(tooManyAttempts(`support-admin:${request.ip}`,8))return response.status(429).json({error:"Muitas tentativas. Aguarde um minuto."});const session=support.adminLogin(String(request.body?.email||""),String(request.body?.password||""));if(!session)return response.status(401).json({error:"Credenciais inválidas."});attempts.delete(`support-admin:${request.ip}`);response.cookie(SUPPORT_COOKIE,session.token,{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production",expires:new Date(session.expiresAt),path:"/"});return response.json({admin:session.admin});});
  app.get("/api/support-admin/me",requireSupport,(request,response)=>response.json({admin:request.supportAdmin}));
  app.post("/api/support-admin/logout",(request,response)=>{support.adminLogout(request.cookies[SUPPORT_COOKIE]);response.clearCookie(SUPPORT_COOKIE,{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production",path:"/"});return response.status(204).end();});
  app.get("/api/support-admin/overview",requireSupport,(_request,response)=>response.json({item:support.overview()}));
  app.get("/api/support-admin/companies",requireSupport,(request,response)=>response.json({items:support.listCompanies(request.query.q)}));
  app.get("/api/support-admin/tickets",requireSupport,(_request,response)=>response.json({items:support.listTickets()}));
  app.get("/api/support-admin/tickets/:id",requireSupport,(request,response)=>{const item=support.adminTicket(request.params.id);return item?response.json({item}):response.status(404).json({error:"Chamado não encontrado."});});
  app.patch("/api/support-admin/tickets/:id",requireSupport,(request,response)=>{try{const item=support.adminReply(request.supportAdmin,request.params.id,request.body||{});return item?response.json({item}):response.status(404).json({error:"Chamado não encontrado."});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/support-admin/privacy-requests",requireSupport,(_request,response)=>response.json({items:support.listPrivacyRequests()}));
  app.patch("/api/support-admin/privacy-requests/:id",requireSupport,(request,response)=>{try{const ok=support.resolvePrivacy(request.supportAdmin,request.params.id,request.body||{});if(ok&&request.body?.status==="completed")support.runRetentionCleanup();return ok?response.json({ok:true}):response.status(404).json({error:"Solicitação não encontrada."});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.patch("/api/support-admin/companies/:id/status",requireSupport,async(request,response)=>{try{if(request.body?.status==="canceled"){await billing.cancel(request.params.id);support.audit(request.supportAdmin.id,request.params.id,"company.status_changed",{status:"canceled",reason:request.body?.reason});return response.json({ok:true});}const ok=support.setCompanyStatus(request.supportAdmin,request.params.id,request.body?.status,request.body?.reason);return ok?response.json({ok:true}):response.status(404).json({error:"Confecção não encontrada."});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.patch("/api/support-admin/companies/:id/plan",requireSupport,async(request,response)=>{try{const item=await billing.changePlan(request.params.id,request.body?.planCode);support.audit(request.supportAdmin.id,request.params.id,"company.plan_changed",{planCode:request.body?.planCode});return response.json({item});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/files/:id",requireUser,(request,response)=>{if(!allowed(request,"orders"))return forbidden(response);try{const file=files.get(request.user.companyId,request.params.id);if(!file)return response.status(404).json({error:"Anexo não encontrado."});response.set("X-Content-Type-Options","nosniff");response.set("Cache-Control","private, no-store");response.type(file.mimeType);response.set("Content-Disposition",`inline; filename*=UTF-8''${encodeURIComponent(file.name)}`);return response.send(file.bytes);}catch(error){return response.status(404).json({error:"Arquivo indisponível."});}});
  app.get("/api/platform/referrals",(request,response)=>{if(!platformAdmin(request))return forbidden(response);return response.json({items:billing.listReferrals()});});
  app.post("/api/platform/referrals",(request,response)=>{if(!platformAdmin(request))return forbidden(response);try{return response.status(201).json({item:billing.createReferral(request.body??{})});}catch(error){return response.status(error.status??400).json({error:error.message});}});

  app.get("/api/auth/me", requireUser, (request, response) =>
    response.json({ user: request.user }),
  );
  app.post("/api/auth/change-password", requireUser, (request, response) => {
    if (tooManyAttempts(`change-pw:${request.user.id}`, 5))
      return response.status(429).json({ error: "Muitas tentativas. Aguarde um minuto." });
    try {
      const session = auth.changePassword(
        request.user.id,
        request.user.companyId,
        request.body?.currentPassword,
        request.body?.newPassword,
      );
      response.cookie(SESSION_COOKIE, session.token, {
        httpOnly: true,
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
        expires: new Date(session.expiresAt),
        path: "/",
      });
      return response.json({ ok: true });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.post("/api/auth/forgot-password", (request, response) => {
    if (tooManyAttempts(`forgot-pw:${request.ip}`, 5))
      return response.status(429).json({ error: "Muitas tentativas. Aguarde um minuto." });
    const email = String(request.body?.email ?? "").trim();
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return response.status(400).json({ error: "Informe um e-mail válido." });
    const result = auth.requestPasswordReset(email);
    return response.json({
      ok: true,
      message: "Se o e-mail estiver cadastrado, as instruções de redefinição foram geradas.",
      ...(process.env.NODE_ENV !== "production" && result ? { devResetToken: result.token } : {}),
    });
  });
  app.post("/api/auth/reset-password", (request, response) => {
    if (tooManyAttempts(`reset-pw:${request.ip}`, 5))
      return response.status(429).json({ error: "Muitas tentativas. Aguarde um minuto." });
    try {
      auth.resetPassword(request.body?.token, request.body?.newPassword);
      return response.json({ ok: true });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.post("/api/auth/logout", (request, response) => {
    auth.logout(request.cookies[SESSION_COOKIE]);
    response.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    });
    response.status(204).end();
  });

  app.get("/api/inventory/reservations", requireUser, (request, response) => {
    if (!allowed(request, "inventory")) return forbidden(response);
    return response.json({ items: inventory.reservedMap(request.user.companyId) });
  });

  app.get(
    "/api/inventory/:materialId/movements",
    requireUser,
    (request, response) => {
      if (!allowed(request, "inventory"))
        return forbidden(response);
      return response.json({
        items: inventory.listMovements(
          request.user.companyId,
          request.params.materialId,
        ),
      });
    },
  );

  app.post(
    "/api/inventory/:materialId/movements",
    requireUser,
    (request, response) => {
      if (!allowed(request, "inventory"))
        return forbidden(response);
      try {
        const movement = inventory.move(
          request.user.companyId,
          request.user.id,
          request.params.materialId,
          request.body ?? {},
        );
        return response.status(201).json({ item: movement });
      } catch (error) {
        return response
          .status(error.status ?? 400)
          .json({ error: error.message });
      }
    },
  );

  app.get("/api/purchases", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    const result=purchases.list(request.user.companyId,{...request.query,page:request.query.page??1,pageSize:request.query.pageSize??50});
    return response.json(Array.isArray(result)?{items:result}:result);
  });
  app.post("/api/purchases", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    try {
      return response.status(201).json({
        item: purchases.create(
          request.user.companyId,
          request.user.id,
          request.body,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.get("/api/purchases/:id", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    const item = purchases.get(request.user.companyId, request.params.id);
    return item
      ? response.json({ item })
      : response.status(404).json({ error: "Compra não encontrada." });
  });
  app.post("/api/purchases/:id/approve", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    try {
      return response.json({
        item: purchases.approve(
          request.user.companyId,
          request.user.id,
          request.params.id,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.post("/api/purchases/:id/receive", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    try {
      return response.json({
        item: purchases.receive(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.body?.lines,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.put("/api/purchases/:id", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    try {
      return response.json({
        item: purchases.update(request.user.companyId, request.user.id, request.params.id, request.body ?? {}),
      });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.post("/api/purchases/:id/cancel", requireUser, (request, response) => {
    if (!allowed(request, "purchases")) return forbidden(response);
    try {
      purchases.cancel(request.user.companyId, request.user.id, request.params.id);
      return response.status(204).end();
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });

  app.get("/api/finance/cashflow/projected", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    return response.json({ items: finance.projectedCashflow(request.user.companyId) });
  });
  app.post("/api/finance", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    try {
      return response.status(201).json({
        item: finance.create(request.user.companyId, request.user.id, request.body ?? {}),
      });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.patch("/api/finance/:id", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    try {
      return response.json({
        item: finance.update(request.user.companyId, request.user.id, request.params.id, request.body ?? {}),
      });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.delete("/api/finance/:id", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    try {
      return finance.remove(request.user.companyId, request.user.id, request.params.id)
        ? response.status(204).end()
        : response.status(404).json({ error: "Lançamento financeiro não encontrado." });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });

  app.get("/api/finance/:type", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    if (!["payable", "receivable"].includes(request.params.type))
      return response
        .status(404)
        .json({ error: "Tipo de lançamento não encontrado." });
    const result=finance.list(request.user.companyId,request.params.type,{...request.query,page:request.query.page??1,pageSize:request.query.pageSize??50});
    return response.json(Array.isArray(result)?{items:result}:result);
  });
  app.get("/api/finance/:id/payments", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    return response.json({
      items: finance.payments(request.user.companyId, request.params.id),
    });
  });
  app.post("/api/finance/:id/payments", requireUser, (request, response) => {
    if (!allowed(request, "finance")) return forbidden(response);
    try {
      return response.status(201).json({
        item: finance.pay(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.body ?? {},
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });

  app.get("/api/sales-orders", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    return response.json(salesOrders.list(request.user.companyId, request.query));
  });
  app.get("/api/reports/product-profitability", requireUser, (request, response) => {
    if (!allowed(request, "reports")) return forbidden(response);
    return response.json({ items: productProfitability.list(request.user.companyId, request.query) });
  });
  app.get("/api/dashboard/analytics", requireUser, (request,response)=>{if(!allowed(request,"reports"))return forbidden(response);return response.json({item:analytics.dashboard(request.user.companyId,request.query)});});
  app.get("/api/reports/:type", requireUser, (request,response)=>{if(!allowed(request,"reports"))return forbidden(response);try{return response.json(analytics.report(request.user.companyId,request.params.type,request.query));}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/sales-representatives",requireUser,(request,response)=>{if(!allowed(request,"orders"))return forbidden(response);return response.json(representatives.list(request.user.companyId,{limit:request.query.pageSize,offset:(Math.max(1,Number(request.query.page)||1)-1)*(Number(request.query.pageSize)||100)}));});
  app.post("/api/sales-representatives",requireUser,(request,response)=>{if(!allowed(request,"orders"))return forbidden(response);try{return response.status(201).json({item:representatives.create(request.user.companyId,request.user.id,request.body??{})});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.patch("/api/sales-representatives/:id",requireUser,(request,response)=>{if(!allowed(request,"orders"))return forbidden(response);try{const item=representatives.update(request.user.companyId,request.user.id,request.params.id,request.body??{});return item?response.json({item}):response.status(404).json({error:"Representante não encontrado."});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/employees",requireUser,(request,response)=>{if(!allowed(request,"production"))return forbidden(response);return response.json(employees.list(request.user.companyId,{limit:request.query.pageSize,offset:(Math.max(1,Number(request.query.page)||1)-1)*(Number(request.query.pageSize)||100)}));});
  app.post("/api/employees",requireUser,(request,response)=>{if(!allowed(request,"production"))return forbidden(response);try{return response.status(201).json({item:employees.create(request.user.companyId,request.user.id,request.body??{})});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.patch("/api/employees/:id",requireUser,(request,response)=>{if(!allowed(request,"production"))return forbidden(response);try{const item=employees.update(request.user.companyId,request.user.id,request.params.id,request.body??{});return item?response.json({item}):response.status(404).json({error:"Funcionário não encontrado."});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.get("/api/production-workflow",requireUser,(request,response)=>{if(!allowed(request,"production"))return forbidden(response);return response.json({items:productionWorkflow.list(request.user.companyId)});});
  app.put("/api/production-workflow",requireUser,(request,response)=>{if(!allowed(request,"production"))return forbidden(response);try{return response.json({items:productionWorkflow.save(request.user.companyId,request.user.id,request.body?.steps)});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.post("/api/sales-orders", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    try {
      return response.status(201).json({ item: salesOrders.create(request.user.companyId, request.user.id, request.body ?? {}) });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.get("/api/sales-orders/:id", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    const item=salesOrders.get(request.user.companyId,request.params.id);
    return item ? response.json({item}) : response.status(404).json({error:"Pedido não encontrado."});
  });
  app.post("/api/sales-orders/:id/confirm", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    try { return response.json({item:salesOrders.confirm(request.user.companyId,request.user.id,request.params.id)}); }
    catch(error) { return response.status(error.status ?? 400).json({error:error.message}); }
  });
  app.post("/api/sales-orders/:id/convert",requireUser,(request,response)=>{if(!allowed(request,"orders"))return forbidden(response);try{return response.json({item:salesOrders.convertQuote(request.user.companyId,request.user.id,request.params.id)});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.post("/api/sales-orders/:id/deliver", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    let uploaded=null;
    try {
      const input={...(request.body??{}),shipment:{...(request.body?.shipment??{})}};
      if(input.proofFile){uploaded=files.save(request.user.companyId,request.user.id,"sales_order",request.params.id,input.proofFile);input.shipment.proofReference=uploaded.id;delete input.proofFile;}
      return response.json({item:salesOrders.deliver(request.user.companyId,request.user.id,request.params.id,input)});
    } catch(error) { if(uploaded)files.remove(request.user.companyId,uploaded.id);return response.status(error.status ?? 400).json({error:error.message}); }
  });
  app.post("/api/sales-orders/:id/cancel", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    try { return response.json({item:salesOrders.cancel(request.user.companyId,request.user.id,request.params.id)}); }
    catch(error) { return response.status(error.status ?? 400).json({error:error.message}); }
  });
  app.put("/api/sales-orders/:id", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    try { return response.json({item:salesOrders.update(request.user.companyId,request.user.id,request.params.id,request.body ?? {})}); }
    catch(error) { return response.status(error.status ?? 400).json({error:error.message}); }
  });
  app.post("/api/sales-orders/:id/return", requireUser, (request, response) => {
    if (!allowed(request, "orders")) return forbidden(response);
    try { return response.json({item:salesOrders.returnItems(request.user.companyId,request.user.id,request.params.id,request.body ?? {})}); }
    catch(error) { return response.status(error.status ?? 400).json({error:error.message}); }
  });

  app.get("/api/facades", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    const result=facades.list(request.user.companyId,{...request.query,page:request.query.page??1,pageSize:request.query.pageSize??50});
    return response.json(Array.isArray(result)?{items:result}:result);
  });
  app.post("/api/facades", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    try { return response.status(201).json({item:facades.create(request.user.companyId,request.user.id,request.body??{})}); }
    catch(error) { return response.status(error.status??400).json({error:error.message}); }
  });
  app.get("/api/facades/suppliers", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    return response.json({items:facades.suppliers(request.user.companyId)});
  });
  app.get("/api/facades/:id", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    const item=facades.get(request.user.companyId,request.params.id);
    return item?response.json({item}):response.status(404).json({error:"Envio para facção não encontrado."});
  });
  app.patch("/api/facades/:id", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    try { return response.json({item:facades.update(request.user.companyId,request.user.id,request.params.id,request.body??{})}); }
    catch(error) { return response.status(error.status??400).json({error:error.message}); }
  });
  app.post("/api/facades/:id/cancel", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    try { return response.json({item:facades.cancel(request.user.companyId,request.user.id,request.params.id)}); }
    catch(error) { return response.status(error.status??400).json({error:error.message}); }
  });
  app.post("/api/facades/:id/returns", requireUser, (request, response) => {
    if (!allowed(request, "facades")) return forbidden(response);
    try { return response.status(201).json({item:facades.receive(request.user.companyId,request.user.id,request.params.id,request.body??{})}); }
    catch(error) { return response.status(error.status??400).json({error:error.message}); }
  });

  app.get("/api/customers", requireUser, (request, response) => {
    if (!allowed(request, "customers")) return forbidden(response);
    const options={...request.query,page:request.query.page??1,pageSize:request.query.pageSize??100};
    const result=customers.list(request.user.companyId,options);
    return response.json(Array.isArray(result)?{items:result}:result);
  });
  app.get("/api/customers/:id/history", requireUser, (request, response) => {
    if (!allowed(request, "customers")) return forbidden(response);
    const item=customers.history(request.user.companyId,request.params.id);
    return item?response.json({item}):response.status(404).json({error:"Cliente não encontrado."});
  });
  app.get("/api/suppliers/:id/history", requireUser, (request, response) => {
    if (!allowed(request, "suppliers")) return forbidden(response);
    const item=suppliers.history(request.user.companyId,request.params.id);
    return item?response.json({item}):response.status(404).json({error:"Fornecedor não encontrado."});
  });
  app.post("/api/suppliers/:id/evaluations",requireUser,(request,response)=>{if(!allowed(request,"suppliers"))return forbidden(response);try{return response.status(201).json(suppliers.evaluate(request.user.companyId,request.user.id,request.params.id,request.body??{}));}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.post("/api/customers", requireUser, (request, response) => {
    if (!allowed(request, "customers")) return forbidden(response);
    try {
      return response.status(201).json({
        item: customers.create(
          request.user.companyId,
          request.user.id,
          request.body,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.get("/api/customers/:id", requireUser, (request, response) => {
    if (!allowed(request, "customers")) return forbidden(response);
    const item = customers.get(request.user.companyId, request.params.id);
    return item
      ? response.json({ item })
      : response.status(404).json({ error: "Cliente não encontrado." });
  });
  app.put("/api/customers/:id", requireUser, (request, response) => {
    if (!allowed(request, "customers")) return forbidden(response);
    try {
      const item = customers.update(
        request.user.companyId,
        request.user.id,
        request.params.id,
        request.body,
      );
      return item
        ? response.json({ item })
        : response.status(404).json({ error: "Cliente não encontrado." });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.delete("/api/customers/:id", requireUser, (request, response) => {
    if (!allowed(request, "customers")) return forbidden(response);
    return customers.deactivate(
      request.user.companyId,
      request.user.id,
      request.params.id,
    )
      ? response.status(204).end()
      : response
          .status(404)
          .json({ error: "Cliente não encontrado ou já inativo." });
  });

  app.get("/api/products/stock-summary", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    return response.json({ items: productSpecs.stockSummary(request.user.companyId) });
  });
  app.get("/api/products/:id/variants", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    return response.json({
      items: productSpecs.variants(request.user.companyId, request.params.id),
    });
  });
  app.post("/api/products/:id/variants", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    try {
      return response.status(201).json({
        item: productSpecs.addVariant(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.body,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.patch("/api/products/:id/variants/:variantId", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    try {
      return response.json({
        item: productSpecs.updateVariant(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.params.variantId,
          request.body ?? {},
        ),
      });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.post("/api/products/:id/variants/:variantId/adjust", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    try {
      return response.json({
        item: productSpecs.adjustStock(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.params.variantId,
          request.body ?? {},
        ),
      });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });
  app.get("/api/products/:id/variants/:variantId/movements", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    const items = productSpecs.variantMovements(request.user.companyId, request.params.id, request.params.variantId);
    return items ? response.json({ items }) : response.status(404).json({ error: "Variação não encontrada." });
  });
  app.get("/api/products/:id/recipes", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    return response.json({
      items: productSpecs.recipes(request.user.companyId, request.params.id),
    });
  });
  app.post("/api/products/:id/recipes", requireUser, (request, response) => {
    if (!allowed(request, "products")) return forbidden(response);
    try {
      return response.status(201).json({
        item: productSpecs.saveRecipe(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.body,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });

  app.get("/api/production-orders", requireUser, (request, response) => {
    if (!allowed(request, "production")) return forbidden(response);
    return response.json(productionOrders.list(request.user.companyId,request.query));
  });
  app.post("/api/production-orders", requireUser, (request, response) => {
    if (!allowed(request, "production")) return forbidden(response);
    try {
      return response
        .status(201)
        .json({
          item: productionOrders.create(
            request.user.companyId,
            request.user.id,
            request.body,
          ),
        });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.get("/api/production-orders/:id", requireUser, (request, response) => {
    if (!allowed(request, "production")) return forbidden(response);
    const item = productionOrders.get(
      request.user.companyId,
      request.params.id,
    );
    return item
      ? response.json({ item })
      : response
          .status(404)
          .json({ error: "Ordem de produção não encontrada." });
  });
  app.patch("/api/production-orders/:id", requireUser, (request, response) => {
    if (!allowed(request, "production")) return forbidden(response);
    try {
      return response.json({
        item: productionOrders.update(
          request.user.companyId,
          request.user.id,
          request.params.id,
          request.body ?? {},
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.get(
    "/api/production-orders/:id/events",
    requireUser,
    (request, response) => {
      if (!allowed(request, "production"))
        return forbidden(response);
      const items = productionOrders.events(
        request.user.companyId,
        request.params.id,
      );
      return items
        ? response.json({ items })
        : response
            .status(404)
            .json({ error: "Ordem de produção não encontrada." });
    },
  );
  app.post(
    "/api/production-orders/:id/advance",
    requireUser,
    (request, response) => {
      if (!allowed(request, "production"))
        return forbidden(response);
      try {
        return response.json({
          item: productionOrders.advance(
            request.user.companyId,
            request.user.id,
            request.params.id,
            request.body?.nextStageKey??request.body?.nextStatus,
          ),
        });
      } catch (error) {
        return response
          .status(error.status ?? 400)
          .json({ error: error.message });
      }
    },
  );
  app.post(
    "/api/production-orders/:id/complete",
    requireUser,
    (request, response) => {
      if (!allowed(request, "production"))
        return forbidden(response);
      try {
        return response.json({
          item: productionOrders.complete(
            request.user.companyId,
            request.user.id,
            request.params.id,
            request.body ?? {},
          ),
        });
      } catch (error) {
        return response
          .status(error.status ?? 400)
          .json({ error: error.message });
      }
    },
  );
  app.post("/api/production-orders/:id/progress",requireUser,(request,response)=>{if(!allowed(request,"production"))return forbidden(response);try{return response.json({item:productionOrders.recordProgress(request.user.companyId,request.user.id,request.params.id,request.body??{})});}catch(error){return response.status(error.status??400).json({error:error.message});}});
  app.post(
    "/api/production-orders/:id/cancel",
    requireUser,
    (request, response) => {
      if (!allowed(request, "production"))
        return forbidden(response);
      try {
        return response.json({
          item: productionOrders.cancel(
            request.user.companyId,
            request.user.id,
            request.params.id,
          ),
        });
      } catch (error) {
        return response
          .status(error.status ?? 400)
          .json({ error: error.message });
      }
    },
  );

  app.get("/api/users", requireUser, (request, response) => {
    if (request.user.role !== "owner" || !allowed(request, "users"))
      return response
        .status(403)
        .json({ error: "Acesso restrito à proprietária no plano Empresarial." });
    const page=Math.max(1,Math.floor(Number(request.query.page)||1));const pageSize=Math.max(1,Math.min(100,Math.floor(Number(request.query.pageSize)||50)));const query=typeof request.query.query==="string"?request.query.query.trim().slice(0,120):"";const sort={name:"name",email:"email",role:"role",createdAt:"created_at"}[request.query.sort]??"name";const direction=String(request.query.direction).toLowerCase()==="desc"?"DESC":"ASC";const filters=["company_id=?"];const params=[request.user.companyId];if(query){filters.push("(name LIKE ? OR email LIKE ?)");params.push(`%${query}%`,`%${query}%`)}const where=filters.join(" AND ");
    const users = database.prepare(`SELECT id,name,email,role,active,created_at FROM users WHERE ${where} ORDER BY ${sort} ${direction} LIMIT ? OFFSET ?`).all(...params,pageSize,(page-1)*pageSize).map((user) => ({ ...user, status: user.active ? "Ativo" : "Inativo" }));
    const total=database.prepare(`SELECT COUNT(*) AS total FROM users WHERE ${where}`).get(...params).total;
    response.json({items:users,page,pageSize,total});
  });

  app.post("/api/users", requireUser, (request, response) => {
    if (request.user.role !== "owner" || !allowed(request, "users"))
      return response
        .status(403)
        .json({ error: "Acesso restrito à proprietária no plano Empresarial." });
    const { name, email, password, role } = request.body ?? {};
    if (
      !["owner", "manager", "production", "sales"].includes(role) ||
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 80 ||
      typeof email !== "string" ||
      email.length > 254 ||
      !email.includes("@") ||
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 256
    )
      return response.status(400).json({
        error:
          "Nome, e-mail, perfil e senha com 12 caracteres são obrigatórios.",
      });
    try {
      const id = randomUUID();
      database.transaction(() => {
        database
          .prepare(
            "INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES (?,?,?,?,?,?)",
          )
          .run(
            id,
            name.trim(),
            email.trim().toLowerCase(),
            hashPassword(password),
            role,
            request.user.companyId,
          );
        writeAudit(database, request.user, "created", "user", id);
      })();
      response.status(201).json({
        id,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        status: "Ativo",
      });
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        return response
          .status(409)
          .json({ error: "Já existe um usuário com esse e-mail." });
      throw error;
    }
  });

  app.patch("/api/users/:id", requireUser, (request, response) => {
    if (request.user.role !== "owner" || !allowed(request, "users"))
      return response
        .status(403)
        .json({ error: "Acesso restrito à proprietária no plano Empresarial." });
    const { name, email, role, active, password } = request.body ?? {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 80 ||
      typeof email !== "string" ||
      email.length > 254 ||
      !email.includes("@") ||
      !["owner", "manager", "production", "sales"].includes(role) ||
      typeof active !== "boolean" ||
      (password !== undefined && password !== "" && (typeof password !== "string" || password.length < 12 || password.length > 256))
    )
      return response
        .status(400)
        .json({ error: "Informe nome, e-mail, perfil, situação e senha (se informada, mínimo 12 caracteres) válidos." });
    try {
      const result = database.transaction(() => {
        const updated = password
          ? database
              .prepare(
                "UPDATE users SET name = ?, email = ?, role = ?, active = ?, password_hash = ? WHERE id = ? AND company_id = ?",
              )
              .run(
                name.trim(),
                email.trim().toLowerCase(),
                role,
                Number(active),
                hashPassword(password),
                request.params.id,
                request.user.companyId,
              )
          : database
              .prepare(
                "UPDATE users SET name = ?, email = ?, role = ?, active = ? WHERE id = ? AND company_id = ?",
              )
              .run(
                name.trim(),
                email.trim().toLowerCase(),
                role,
                Number(active),
                request.params.id,
                request.user.companyId,
              );
        if (updated.changes && (!active || password)) {
          database.prepare("DELETE FROM sessions WHERE user_id = ?").run(request.params.id);
        }
        if (updated.changes)
          writeAudit(
            database,
            request.user,
            "updated",
            "user",
            request.params.id,
          );
        return updated;
      })();
      if (!result.changes)
        return response.status(404).json({ error: "Usuário não encontrado." });
      return response.json({
        id: request.params.id,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role,
        active,
        status: active ? "Ativo" : "Inativo",
      });
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        return response
          .status(409)
          .json({ error: "Já existe um usuário com esse e-mail." });
      throw error;
    }
  });

  app.delete("/api/users/:id", requireUser, (request, response) => {
    if (request.user.role !== "owner" || !allowed(request, "users"))
      return response
        .status(403)
        .json({ error: "Acesso restrito à proprietária no plano Empresarial." });
    if (request.params.id === request.user.id)
      return response
        .status(400)
        .json({ error: "Não é possível remover o próprio usuário." });
    const result = database.transaction(() => {
      const removed = database
        .prepare("DELETE FROM users WHERE id = ? AND company_id = ?")
        .run(request.params.id, request.user.companyId);
      if (removed.changes)
        writeAudit(
          database,
          request.user,
          "deleted",
          "user",
          request.params.id,
        );
      return removed;
    })();
    return result.changes
      ? response.status(204).end()
      : response.status(404).json({ error: "Usuário não encontrado." });
  });

  app.get("/api/audit", requireUser, (request, response) => {
    if (!allowed(request, "audit"))
      return response
        .status(403)
        .json({ error: "Seu perfil não tem acesso a essa área." });
    const items = database
      .prepare(
        "SELECT audit_logs.id,audit_logs.action,audit_logs.entity,audit_logs.entity_id,audit_logs.created_at,users.name AS user_name FROM audit_logs LEFT JOIN users ON users.id = audit_logs.user_id AND users.company_id = audit_logs.company_id WHERE audit_logs.company_id = ? ORDER BY audit_logs.created_at DESC LIMIT 200",
      )
      .all(request.user.companyId);
    return response.json({ items });
  });

  app.use("/api/:collection", requireUser, (request, response, next) => {
    // This middleware serves only the collection root. Let dedicated routes
    // and the normal 404 handler own nested API paths such as /products/:id.
    if (request.path !== "/") return next();
    const { collection } = request.params;
    if (!COLLECTIONS.has(collection))
      return response.status(404).json({ error: "Área não encontrada." });
    if (!allowed(request, collection))
      return response
        .status(403)
        .json({ error: "Seu perfil ou plano não tem acesso a essa área." });
    request.collection = collection;
    next();
  });

  app.get("/api/:collection", (request, response) =>
    response.json({
      ...(() => { const result = records.list(request.user.companyId, request.collection, { page: request.query.page ?? 1, pageSize: request.query.pageSize ?? 100, query: request.query.query, sort: request.query.sort, direction: request.query.direction }); return Array.isArray(result) ? { items: result } : result; })(),
    }),
  );
  app.post("/api/:collection", (request, response) => {
    try {
      return response.status(201).json({
        item: records.create(
          request.user.companyId,
          request.collection,
          request.body,
          request.user.id,
        ),
      });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.patch("/api/:collection/:id", (request, response) => {
    try {
      const item = records.update(
        request.user.companyId,
        request.collection,
        request.params.id,
        request.body,
        request.user.id,
      );
      return item
        ? response.json({ item })
        : response.status(404).json({ error: "Registro não encontrado." });
    } catch (error) {
      return response
        .status(error.status ?? 400)
        .json({ error: error.message });
    }
  });
  app.delete("/api/:collection/:id", (request, response) => {
    try {
      return records.remove(
        request.user.companyId,
        request.collection,
        request.params.id,
        request.user.id,
      )
        ? response.status(204).end()
        : response.status(404).json({ error: "Registro não encontrado." });
    } catch (error) {
      return response.status(error.status ?? 400).json({ error: error.message });
    }
  });

  if (process.env.NODE_ENV === "production") {
    const indexFile=resolve(dirname(fileURLToPath(import.meta.url)),"../../dist/index.html");
    app.use((request,response,next)=>{
      if(request.method!=="GET"||request.path.startsWith("/api/"))return next();
      return response.sendFile(indexFile);
    });
  }

  app.use((error, _request, response, _next) => {
    console.error(error);
    if (response.headersSent) return;
    response
      .status(500)
      .json({ error: "Ocorreu um erro ao processar a solicitação." });
  });
  return app;
}

function forbidden(response) {
  return response
    .status(403)
    .json({ error: "Seu perfil não tem acesso a essa área." });
}

function platformAdmin(request){
  const expected=process.env.PLATFORM_ADMIN_TOKEN;
  const actual=request.get("authorization")?.replace(/^Bearer\s+/i,"");
  if(!expected||!actual)return false;
  const a=Buffer.from(actual),b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}

function writeAudit(database, user, action, entity, entityId) {
  database
    .prepare(
      "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
    )
    .run(randomUUID(), user.companyId, user.id, action, entity, entityId);
}
