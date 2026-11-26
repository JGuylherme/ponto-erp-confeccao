import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { SupportService } from "./support-service.js";

function database(){
 const db=new Database(":memory:");db.pragma("foreign_keys=ON");
 db.exec(`CREATE TABLE companies(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT DEFAULT CURRENT_TIMESTAMP,plan_code TEXT DEFAULT 'professional',subscription_status TEXT DEFAULT 'active',billing_customer_id TEXT,billing_subscription_id TEXT,billing_payment_url TEXT,canceled_at TEXT);
 CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT,password_hash TEXT,role TEXT,company_id TEXT REFERENCES companies(id),active INTEGER DEFAULT 1,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id TEXT REFERENCES users(id),expires_at INTEGER);
 CREATE TABLE records(id TEXT PRIMARY KEY,company_id TEXT,collection TEXT,payload TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE stored_files(id TEXT PRIMARY KEY,company_id TEXT,storage_key TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE audit_logs(id TEXT PRIMARY KEY,company_id TEXT,user_id TEXT,action TEXT,entity TEXT,entity_id TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE policy_acceptances(id TEXT PRIMARY KEY,company_id TEXT REFERENCES companies(id),user_id TEXT REFERENCES users(id),terms_version TEXT,privacy_version TEXT,accepted_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE saas_checkout_sessions(id TEXT PRIMARY KEY,company_id TEXT UNIQUE REFERENCES companies(id),plan_code TEXT,referral_code TEXT,setup_amount REAL,monthly_amount REAL,setup_checkout_url TEXT,subscription_checkout_url TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP,updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE saas_referral_commissions(id TEXT PRIMARY KEY,company_id TEXT,amount REAL);
 INSERT INTO companies(id,name) VALUES('co','Confecção teste');
 INSERT INTO users(id,name,email,password_hash,role,company_id) VALUES('u','Ana','ana@example.test','x','owner','co');
 INSERT INTO records(id,company_id,collection,payload) VALUES('r','co','products','{"name":"Body"}');`);
 db.exec(readFileSync(new URL("../infrastructure/migrations/020_support_retention.sql",import.meta.url),"utf8"));
 return db;
}

test("support portal authenticates separately, serves export, handles tickets and purges expired tenant data",(t)=>{
 const previous={email:process.env.SUPPORT_ADMIN_EMAIL,password:process.env.SUPPORT_ADMIN_PASSWORD,name:process.env.SUPPORT_ADMIN_NAME};
 process.env.SUPPORT_ADMIN_EMAIL="admin@example.test";process.env.SUPPORT_ADMIN_PASSWORD="long-enough-test-secret";process.env.SUPPORT_ADMIN_NAME="Support";
 t.after(()=>{for(const [k,v] of Object.entries({SUPPORT_ADMIN_EMAIL:previous.email,SUPPORT_ADMIN_PASSWORD:previous.password,SUPPORT_ADMIN_NAME:previous.name}))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const db=database();t.after(()=>db.close());const support=new SupportService(db);
 assert.equal(support.ensureInitialAdmin(),true);const session=support.adminLogin(process.env.SUPPORT_ADMIN_EMAIL,process.env.SUPPORT_ADMIN_PASSWORD);assert.ok(support.adminSession(session.token));
 const ticket=support.createTicket("co","u",{subject:"Falha no estoque",message:"Não consigo atualizar o saldo."});
 assert.equal(support.listTickets()[0].subject,"Falha no estoque");
 support.adminReply(session.admin,ticket.id,{body:"Estamos verificando.",status:"in_progress",priority:"high"});
 assert.equal(support.ticket("co",ticket.id).messages.length,2);
 const exported=support.export("co","u","json");assert.equal(exported.data.records[0].id,"r");assert.equal(exported.data.sessions,undefined);assert.equal(exported.data.users[0].password_hash,undefined);
 const requestId=support.createPrivacyRequest("co","u",{type:"deletion",details:"Encerrar e eliminar a conta."});
 support.resolvePrivacy(session.admin,requestId,{status:"completed",resolution:"Solicitação processada."});
 assert.equal(support.runRetentionCleanup(),1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM records WHERE company_id='co'").get().n,0);
 assert.equal(db.prepare("SELECT data_purged_at FROM companies WHERE id='co'").get().data_purged_at!=null,true);
 assert.equal(db.prepare("SELECT email,active FROM users WHERE id='u'").get().active,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM support_tickets WHERE company_id='co'").get().n,0);
});
