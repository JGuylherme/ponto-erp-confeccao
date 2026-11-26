import { randomUUID } from "node:crypto";

export class SalesRepresentativeService {
  constructor(database) { this.database = database; }

  list(companyId, { limit = 100, offset = 0 } = {}) {
    const page = paging(limit, offset);
    const items = this.database.prepare(`
      SELECT r.id,r.name,r.email,r.phone,r.commission_rate AS commissionRate,r.active,
        COUNT(DISTINCT c.id) AS orderCount,COALESCE(SUM(c.amount),0) AS commissionAmount,
        COALESCE(SUM(c.amount-COALESCE(f.paid_amount,0)),0) AS unpaidCommission
      FROM sales_representatives r LEFT JOIN sales_commissions c ON c.representative_id=r.id AND c.company_id=r.company_id
      LEFT JOIN financial_entries f ON f.id=c.financial_entry_id AND f.company_id=c.company_id
      WHERE r.company_id=? GROUP BY r.id ORDER BY r.active DESC,r.name COLLATE NOCASE LIMIT ? OFFSET ?
    `).all(companyId,page.limit,page.offset);
    const total=this.database.prepare("SELECT COUNT(*) AS total FROM sales_representatives WHERE company_id=?").get(companyId).total;
    return {items,page:Math.floor(page.offset/page.limit)+1,pageSize:page.limit,total};
  }

  create(companyId,userId,input) {
    const value=normalize(input);
    validate(value);
    const id=randomUUID();
    this.database.transaction(()=>{
      this.database.prepare("INSERT INTO sales_representatives (id,company_id,name,email,phone,commission_rate) VALUES (?,?,?,?,?,?)").run(id,companyId,value.name,value.email,value.phone,value.commissionRate);
      audit(this.database,companyId,userId,"created",id);
    })();
    return this.get(companyId,id);
  }

  update(companyId,userId,id,input) {
    const value=normalize(input);validate(value);
    const result=this.database.transaction(()=>{
      const changed=this.database.prepare("UPDATE sales_representatives SET name=?,email=?,phone=?,commission_rate=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(value.name,value.email,value.phone,value.commissionRate,Number(value.active),id,companyId);
      if(changed.changes)audit(this.database,companyId,userId,"updated",id);
      return changed.changes;
    })();
    return result?this.get(companyId,id):null;
  }

  get(companyId,id) {
    const item=this.database.prepare("SELECT id,name,email,phone,commission_rate AS commissionRate,active FROM sales_representatives WHERE id=? AND company_id=?").get(id,companyId);
    if(!item)return null;
    item.commissions=this.database.prepare(`SELECT c.id,c.sales_order_id AS salesOrderId,c.commission_rate AS commissionRate,c.commission_base AS commissionBase,c.amount,f.paid_amount AS paidAmount,f.amount-f.paid_amount AS balance,f.due_date AS dueDate FROM sales_commissions c LEFT JOIN financial_entries f ON f.id=c.financial_entry_id AND f.company_id=c.company_id WHERE c.company_id=? AND c.representative_id=? ORDER BY c.created_at DESC`).all(companyId,id);
    return item;
  }

  remove(companyId,userId,id) {
    const result=this.database.transaction(()=>{
      const changed=this.database.prepare("UPDATE sales_representatives SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=? AND active=1").run(id,companyId);
      if(changed.changes)audit(this.database,companyId,userId,"deactivated",id);
      return changed.changes;
    })();
    return result>0;
  }
}

function normalize(input){return{name:text(input?.name),email:text(input?.email).toLowerCase()||null,phone:text(input?.phone)||null,commissionRate:Number(input?.commissionRate),active:input?.active!==false};}
function validate(value){if(!value.name||value.name.length>120)throw invalid("Informe o nome do representante.");if(value.email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)||value.email.length>254))throw invalid("Informe um e-mail válido.");if(value.phone&&value.phone.length>40)throw invalid("O telefone deve ter até 40 caracteres.");if(!Number.isFinite(value.commissionRate)||value.commissionRate<0||value.commissionRate>100||Math.abs(value.commissionRate*100-Math.round(value.commissionRate*100))>1e-7)throw invalid("A comissão deve ser de 0% a 100%, com até duas casas decimais.");}
function paging(limit,offset){const safeLimit=Number.isInteger(Number(limit))?Math.max(1,Math.min(100,Number(limit))):100;const safeOffset=Number.isInteger(Number(offset))?Math.max(0,Number(offset)):0;return{limit:safeLimit,offset:safeOffset};}
function audit(db,companyId,userId,action,id){db.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),companyId,userId,`representative.${action}`,"sales_representative",id);}
function text(value){return typeof value==="string"?value.trim():"";}
function invalid(message){const error=new Error(message);error.status=400;return error;}
