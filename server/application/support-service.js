import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { hashPassword } from "./auth-service.js";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const json = (value) => JSON.stringify(value ?? {});

export class SupportService {
  constructor(database, files) { this.db = database; this.files = files; }

  ensureInitialAdmin() {
    const email = process.env.SUPPORT_ADMIN_EMAIL?.trim();
    const password = process.env.SUPPORT_ADMIN_PASSWORD;
    if (!email || !password) return false;
    if (password.length < 16) throw new Error("SUPPORT_ADMIN_PASSWORD deve ter pelo menos 16 caracteres.");
    if (!this.db.prepare("SELECT id FROM support_admins LIMIT 1").get()) {
      this.db.prepare("INSERT INTO support_admins(id,name,email,password_hash) VALUES(?,?,?,?)")
        .run(randomUUID(), process.env.SUPPORT_ADMIN_NAME?.trim() || "Suporte Ponto", email, hashPassword(password));
    }
    return true;
  }

  adminLogin(email, password) {
    const row = this.db.prepare("SELECT * FROM support_admins WHERE email=? COLLATE NOCASE AND active=1").get(email);
    if (!row || !verify(password, row.password_hash)) return null;
    const token = randomBytes(32).toString("base64url"), expiresAt = Date.now() + 8 * 3600000;
    this.db.prepare("INSERT INTO support_sessions(token_hash,admin_id,expires_at) VALUES(?,?,?)").run(digest(token), row.id, expiresAt);
    return { token, expiresAt, admin: { id: row.id, name: row.name, email: row.email } };
  }
  adminSession(token) {
    if (!token) return null;
    const row = this.db.prepare("SELECT a.id,a.name,a.email,s.expires_at FROM support_sessions s JOIN support_admins a ON a.id=s.admin_id WHERE s.token_hash=? AND a.active=1").get(digest(token));
    if (!row || row.expires_at < Date.now()) { this.db.prepare("DELETE FROM support_sessions WHERE token_hash=?").run(digest(token)); return null; }
    return { id: row.id, name: row.name, email: row.email };
  }
  adminLogout(token) { if (token) this.db.prepare("DELETE FROM support_sessions WHERE token_hash=?").run(digest(token)); }

  exportCatalog(companyId) {
    return this.exportTables().filter((name) => name !== "companies").map((name) => ({ table: name, rows: name==="users"?this.db.prepare("SELECT COUNT(*) n FROM users WHERE company_id=?").get(companyId).n:this.db.prepare(`SELECT COUNT(*) AS n FROM "${name}" WHERE company_id=?`).get(companyId).n }));
  }
  export(companyId, requesterId, format, tableName = null) {
    const company = this.db.prepare("SELECT retention_deadline_at AS deadline,data_purged_at AS purged FROM companies WHERE id=?").get(companyId);
    if (!company || company.purged || (company.deadline && Date.now() > parseSqliteUtc(company.deadline))) throw httpError(410, "O período de exportação desta conta terminou.");
    const tables = this.exportTables();
    if (format === "csv") {
      if (!tables.includes(tableName)) throw httpError(400, "Tabela não disponível para exportação.");
      const rows = this.exportRows(companyId,tableName);
      this.db.prepare("INSERT INTO data_export_audit(id,company_id,requester_id,format,table_name) VALUES(?,?,?,?,?)").run(randomUUID(), companyId, requesterId, format, tableName);
      return csv(rows);
    }
    const payload = {};
    for (const table of tables) payload[table] = this.exportRows(companyId,table);
    payload.attachments=this.db.prepare("SELECT id FROM stored_files WHERE company_id=? ORDER BY created_at").all(companyId).map(({id})=>{const file=this.files?.get(companyId,id);return file?{id:file.id,name:file.name,mimeType:file.mimeType,byteSize:file.byteSize,entityType:file.entityType,entityId:file.entityId,createdAt:file.createdAt,dataBase64:file.bytes.toString("base64")}:null;}).filter(Boolean);
    this.db.prepare("INSERT INTO data_export_audit(id,company_id,requester_id,format) VALUES(?,?,?,'json')").run(randomUUID(), companyId, requesterId);
    return { exportedAt: new Date().toISOString(), companyId, format: "ponto-export-v1", data: payload };
  }

  createTicket(companyId, userId, input) {
    const subject = clean(input?.subject, 160), body = clean(input?.message, 10000);
    if (subject.length < 4 || body.length < 5) throw httpError(400, "Informe o assunto e descreva o problema.");
    const id = randomUUID();
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO support_tickets(id,company_id,created_by,subject,category) VALUES(?,?,?,?,?)").run(id, companyId, userId, subject, clean(input.category,30)||"general");
      this.db.prepare("INSERT INTO support_ticket_messages(id,ticket_id,company_id,author_type,author_id,body) VALUES(?,?,?,'tenant',?,?)").run(randomUUID(),id,companyId,userId,body);
    })();
    return this.ticket(companyId,id);
  }
  tickets(companyId) { return this.db.prepare("SELECT id,subject,category,priority,status,created_at AS createdAt,updated_at AS updatedAt FROM support_tickets WHERE company_id=? ORDER BY updated_at DESC LIMIT 100").all(companyId); }
  ticket(companyId,id) {
    const ticket = this.db.prepare("SELECT id,company_id AS companyId,subject,category,priority,status,created_at AS createdAt,updated_at AS updatedAt,closed_at AS closedAt FROM support_tickets WHERE company_id=? AND id=?").get(companyId,id);
    if (ticket) ticket.messages = this.db.prepare("SELECT author_type AS authorType,body,created_at AS createdAt FROM support_ticket_messages WHERE ticket_id=? AND internal=0 ORDER BY created_at").all(id);
    return ticket;
  }
  replyTicket(companyId,id,userId,body) {
    const text = clean(body,10000); if (text.length < 2) throw httpError(400,"A resposta está vazia.");
    const ticket=this.db.prepare("SELECT id FROM support_tickets WHERE company_id=? AND id=?").get(companyId,id); if(!ticket) return null;
    this.db.transaction(()=>{
      this.db.prepare("INSERT INTO support_ticket_messages(id,ticket_id,company_id,author_type,author_id,body) VALUES(?,?,?,'tenant',?,?)").run(randomUUID(),id,companyId,userId,text);
      this.db.prepare("UPDATE support_tickets SET status=CASE WHEN status='closed' THEN 'open' ELSE status END,updated_at=CURRENT_TIMESTAMP,closed_at=NULL WHERE id=?").run(id);
    })(); return this.ticket(companyId,id);
  }
  createPrivacyRequest(companyId,userId,input) {
    const type=String(input?.type||""); if(!["access","correction","export","deletion","other"].includes(type)) throw httpError(400,"Selecione o tipo de solicitação.");
    const id=randomUUID(); this.db.prepare("INSERT INTO privacy_requests(id,company_id,requester_id,request_type,details) VALUES(?,?,?,?,?)").run(id,companyId,userId,type,clean(input?.details,4000)); return id;
  }
  privacyRequests(companyId) { return this.db.prepare("SELECT id,request_type AS type,details,status,resolution,created_at AS createdAt,completed_at AS completedAt FROM privacy_requests WHERE company_id=? ORDER BY created_at DESC").all(companyId); }

  overview() {
    return {
      companies: this.db.prepare("SELECT COUNT(*) n FROM companies").get().n,
      active: this.db.prepare("SELECT COUNT(*) n FROM companies WHERE subscription_status='active'").get().n,
      pastDue: this.db.prepare("SELECT COUNT(*) n FROM companies WHERE subscription_status IN ('past_due','suspended')").get().n,
      openTickets: this.db.prepare("SELECT COUNT(*) n FROM support_tickets WHERE status<>'closed'").get().n,
      privacyRequests: this.db.prepare("SELECT COUNT(*) n FROM privacy_requests WHERE status NOT IN ('completed','rejected')").get().n,
    };
  }
  listCompanies(query="") {
    const q=`%${String(query).slice(0,100)}%`;
    return this.db.prepare("SELECT c.id,c.name,c.plan_code AS planCode,c.subscription_status AS status,c.created_at AS createdAt,c.retention_deadline_at AS retentionDeadline,(SELECT COUNT(*) FROM users u WHERE u.company_id=c.id AND u.active=1) AS users FROM companies c WHERE c.name LIKE ? OR c.id LIKE ? ORDER BY c.created_at DESC LIMIT 200").all(q,q);
  }
  listTickets() { return this.db.prepare("SELECT t.id,t.company_id AS companyId,c.name AS company,t.subject,t.priority,t.status,t.created_at AS createdAt,t.updated_at AS updatedAt FROM support_tickets t JOIN companies c ON c.id=t.company_id ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,t.updated_at DESC LIMIT 300").all(); }
  adminTicket(id) { const item=this.db.prepare("SELECT t.*,c.name AS company FROM support_tickets t JOIN companies c ON c.id=t.company_id WHERE t.id=?").get(id); if(item)item.messages=this.db.prepare("SELECT * FROM support_ticket_messages WHERE ticket_id=? ORDER BY created_at").all(id); return item; }
  adminReply(admin,id,{body,status,priority}) {
    const ticket=this.db.prepare("SELECT id FROM support_tickets WHERE id=?").get(id); if(!ticket) return null;
    const text=clean(body,10000);
    this.db.transaction(()=>{
      if(text) this.db.prepare("INSERT INTO support_ticket_messages(id,ticket_id,company_id,author_type,author_id,body) SELECT ?,id,company_id,'support',?,? FROM support_tickets WHERE id=?").run(randomUUID(),admin.id,text,id);
      this.db.prepare("UPDATE support_tickets SET status=COALESCE(?,status),priority=COALESCE(?,priority),updated_at=CURRENT_TIMESTAMP,closed_at=CASE WHEN ?='closed' THEN CURRENT_TIMESTAMP WHEN ? IS NOT NULL THEN NULL ELSE closed_at END WHERE id=?").run(validStatus(status),validPriority(priority),status,status,id);
      this.audit(admin.id,null,"ticket.updated",{ticketId:id,status,priority});
    })(); return this.adminTicket(id);
  }
  listPrivacyRequests() { return this.db.prepare("SELECT p.*,c.name AS company FROM privacy_requests p JOIN companies c ON c.id=p.company_id ORDER BY CASE status WHEN 'received' THEN 0 ELSE 1 END,created_at").all(); }
  resolvePrivacy(admin,id,{status,resolution}) {
    if(!["in_progress","completed","rejected"].includes(status)) throw httpError(400,"Status inválido.");
    if(status==="rejected"&&clean(resolution,4000).length<10)throw httpError(400,"Registre o fundamento e a orientação fornecida antes de concluir como não atendida.");
    const row=this.db.prepare("SELECT company_id,request_type FROM privacy_requests WHERE id=?").get(id); if(!row)return null;
    this.db.prepare("UPDATE privacy_requests SET status=?,resolution=?,handled_by=?,completed_at=CASE WHEN ? IN ('completed','rejected') THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?").run(status,clean(resolution,4000),admin.id,status,id);
    if(status==="completed"&&row.request_type==="deletion") this.db.prepare("UPDATE companies SET retention_started_at=COALESCE(retention_started_at,CURRENT_TIMESTAMP),retention_deadline_at=CURRENT_TIMESTAMP WHERE id=?").run(row.company_id);
    this.audit(admin.id,row.company_id,"privacy_request.resolved",{requestId:id,status}); return true;
  }
  setCompanyStatus(admin,id,status,reason="") {
    if(!["active","pending_payment","past_due","suspended","canceled"].includes(status)) throw httpError(400,"Situação inválida.");
    if(status==="active"&&String(reason).trim().length<8)throw httpError(400,"Registre a confirmação do pagamento ou a justificativa antes de reativar o acesso.");
    const fields=status==="active" ? "subscription_status='active',retention_started_at=NULL,retention_deadline_at=NULL,data_purged_at=NULL,canceled_at=NULL" : status==="canceled" ? "subscription_status='canceled',canceled_at=CURRENT_TIMESTAMP,retention_started_at=COALESCE(retention_started_at,CURRENT_TIMESTAMP),retention_deadline_at=COALESCE(retention_deadline_at,datetime('now','+60 days'))" : status==="pending_payment" ? "subscription_status='pending_payment',retention_started_at=NULL,retention_deadline_at=NULL" : status==="past_due" ? "subscription_status='past_due',retention_started_at=COALESCE(retention_started_at,CURRENT_TIMESTAMP),retention_deadline_at=COALESCE(retention_deadline_at,datetime('now','+60 days'))" : "subscription_status='suspended',retention_started_at=COALESCE(retention_started_at,CURRENT_TIMESTAMP),retention_deadline_at=COALESCE(retention_deadline_at,datetime('now','+60 days'))";
    if(status==="active"&&this.db.prepare("SELECT subscription_status FROM companies WHERE id=? AND subscription_status IN ('canceled','archived')").get(id))throw httpError(409,"A conta cancelada deve contratar novamente pelo checkout antes de ser reativada.");
    const changed=this.db.prepare(`UPDATE companies SET ${fields} WHERE id=?`).run(id); if(!changed.changes)return false;
    this.audit(admin.id,id,"company.status_changed",{status,reason:clean(reason,1000)}); return true;
  }
  audit(adminId,companyId,action,details) { this.db.prepare("INSERT INTO support_audit_logs(id,admin_id,company_id,action,details_json) VALUES(?,?,?,?,?)").run(randomUUID(),adminId,companyId,action,json(details)); }

  runRetentionCleanup() {
    const due=this.db.prepare("SELECT id FROM companies WHERE data_purged_at IS NULL AND ((retention_deadline_at IS NOT NULL AND retention_deadline_at<=CURRENT_TIMESTAMP) OR (subscription_status='pending_payment' AND created_at<=datetime('now','-60 days')))").all();
    for(const {id} of due) this.purgeCompany(id);
    return due.length;
  }
  purgeCompany(companyId) {
    const company=this.db.prepare("SELECT id FROM companies WHERE id=? AND data_purged_at IS NULL").get(companyId); if(!company)return false;
    const files=this.db.prepare("SELECT storage_key FROM stored_files WHERE company_id=?").all(companyId);
    const billingIds=this.db.prepare("SELECT billing_customer_id,billing_subscription_id FROM companies WHERE id=?").get(companyId);
    // Support messages and operational tables are removed; narrow billing/policy evidence remains for legal retention.
    const preserve=new Set(["companies","policy_acceptances","saas_checkout_sessions","saas_referral_commissions","privacy_requests","support_audit_logs"]);
    const tables=this.tenantTables().filter(t=>!preserve.has(t)&&t!=="users");
    this.db.pragma("foreign_keys = OFF");
    try {
      this.db.transaction(()=>{
        for(const table of tables) this.db.prepare(`DELETE FROM "${table}" WHERE company_id=?`).run(companyId);
        this.db.prepare("DELETE FROM support_ticket_messages WHERE company_id=?").run(companyId);
        this.db.prepare("DELETE FROM support_tickets WHERE company_id=?").run(companyId);
        this.db.prepare("UPDATE privacy_requests SET requester_id='anonymized',details='',resolution=CASE WHEN status IN ('completed','rejected') THEN resolution ELSE 'Encerrada após o prazo de retenção.' END,status=CASE WHEN status IN ('completed','rejected') THEN status ELSE 'completed' END,completed_at=COALESCE(completed_at,CURRENT_TIMESTAMP) WHERE company_id=?").run(companyId);
        this.db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE company_id=?)").run(companyId);
        this.db.prepare("UPDATE users SET name='Conta encerrada',email='encerrado+'||id||'@invalid.local',password_hash='disabled',active=0 WHERE company_id=?").run(companyId);
        this.db.prepare("UPDATE companies SET name='Conta encerrada '||substr(id,1,8),subscription_status='archived',billing_customer_id=NULL,billing_payment_url=NULL,data_purged_at=CURRENT_TIMESTAMP WHERE id=?").run(companyId);
        this.db.prepare("UPDATE saas_checkout_sessions SET setup_checkout_url=NULL,subscription_checkout_url=NULL,referral_code=NULL WHERE company_id=?").run(companyId);
        if(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='saas_webhook_events'").get()){
          this.db.prepare("UPDATE saas_webhook_events SET payload_json='{}' WHERE payload_json LIKE ? OR payload_json LIKE ? OR payload_json LIKE ?").run(`%${companyId}%`,`%${billingIds?.billing_customer_id||"__none__"}%`,`%${billingIds?.billing_subscription_id||"__none__"}%`);
        }
        this.audit(null,companyId,"company.data_purged",{operationalDataDeleted:true,attachmentsDeleted:files.length});
      })();
    } finally { this.db.pragma("foreign_keys = ON"); }
    for(const file of files) { try { this.files?.removeStorageKey?.(file.storage_key); } catch {} }
    return true;
  }
  tenantTables() {
    return this.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(x=>x.name).filter(name=>{
      if(name==="companies")return true;
      if(["support_ticket_messages","support_tickets","privacy_requests","data_export_audit","support_audit_logs","support_sessions","support_admins","sessions","users","policy_acceptances","saas_checkout_sessions","saas_referral_commissions"].includes(name))return false;
      return this.db.prepare(`PRAGMA table_info("${name}")`).all().some(c=>c.name==="company_id");
    }).sort();
  }
  exportTables(){return [...new Set([...this.tenantTables(),"users","policy_acceptances","saas_checkout_sessions","saas_referral_commissions"])].filter(t=>t!=="sessions").sort();}
  exportRows(companyId,table){
    if(table==="companies")return [this.db.prepare("SELECT id,name,plan_code,subscription_status,created_at FROM companies WHERE id=?").get(companyId)];
    if(table==="users")return this.db.prepare("SELECT id,name,email,role,active,created_at FROM users WHERE company_id=?").all(companyId);
    return this.db.prepare(`SELECT * FROM "${table}" WHERE company_id=?`).all(companyId).map(sanitize);
  }
}

function verify(password,stored){const [salt,key]=String(stored).split(":");if(!salt||!key)return false;const expected=Buffer.from(key,"hex"),actual=scryptSync(password,salt,expected.length);return expected.length===actual.length&&timingSafeEqual(expected,actual);}
function sanitize(row){const out={};for(const [k,v]of Object.entries(row))if(!/(password|token|secret|api_key|storage_key|checkout_url|payment_reference)/i.test(k))out[k]=v;return out;}
function csv(rows){if(!rows.length)return "";const fields=[...new Set(rows.flatMap(r=>Object.keys(r)))];return [fields.map(escapeCsv).join(","),...rows.map(r=>fields.map(f=>escapeCsv(r[f])).join(","))].join("\r\n");}
function escapeCsv(v){let s=v==null?"":typeof v==="object"?JSON.stringify(v):String(v);if(/^[\s\u0000-\u001f]*[=+\-@]/.test(s))s="'"+s;return `"${s.replaceAll('"','""')}"`;}
function clean(v,max){return typeof v==="string"?v.trim().slice(0,max):"";}
function parseSqliteUtc(value){const text=String(value);return Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(text)?text:`${text.replace(" ","T")}Z`);}
function validStatus(v){return ["open","in_progress","waiting_customer","closed"].includes(v)?v:null;}
function validPriority(v){return ["low","normal","high","urgent"].includes(v)?v:null;}
function httpError(status,message){const e=new Error(message);e.status=status;return e;}
