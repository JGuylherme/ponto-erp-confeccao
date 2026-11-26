import { randomUUID } from "node:crypto";

export class EmployeeService {
  constructor(database){this.database=database;}
  list(companyId,{limit=100,offset=0}={}){
    const page=pageArgs(limit,offset);const items=this.database.prepare("SELECT id,name,role,email,phone,active FROM employees WHERE company_id=? ORDER BY active DESC,name COLLATE NOCASE LIMIT ? OFFSET ?").all(companyId,page.limit,page.offset);const total=this.database.prepare("SELECT COUNT(*) AS total FROM employees WHERE company_id=?").get(companyId).total;return{items,page:Math.floor(page.offset/page.limit)+1,pageSize:page.limit,total};
  }
  create(companyId,userId,input){const value=normalize(input);validate(value);const id=randomUUID();this.database.transaction(()=>{this.database.prepare("INSERT INTO employees (id,company_id,name,role,email,phone) VALUES (?,?,?,?,?,?)").run(id,companyId,value.name,value.role,value.email,value.phone);audit(this.database,companyId,userId,"created",id);})();return this.get(companyId,id);}
  update(companyId,userId,id,input){const value=normalize(input);validate(value);const changes=this.database.transaction(()=>{const result=this.database.prepare("UPDATE employees SET name=?,role=?,email=?,phone=?,active=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(value.name,value.role,value.email,value.phone,Number(value.active),id,companyId);if(result.changes)audit(this.database,companyId,userId,"updated",id);return result.changes;})();return changes?this.get(companyId,id):null;}
  get(companyId,id){return this.database.prepare("SELECT id,name,role,email,phone,active FROM employees WHERE company_id=? AND id=?").get(companyId,id)??null;}
  deactivate(companyId,userId,id){const result=this.database.transaction(()=>{const changed=this.database.prepare("UPDATE employees SET active=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=? AND active=1").run(id,companyId);if(changed.changes)audit(this.database,companyId,userId,"deactivated",id);return changed.changes;})();return result>0;}
}
function normalize(input){return{name:text(input?.name),role:text(input?.role)||null,email:text(input?.email).toLowerCase()||null,phone:text(input?.phone)||null,active:input?.active!==false};}
function validate(v){if(!v.name||v.name.length>120)throw bad("Informe o nome do funcionário.");if(v.role&&v.role.length>100)throw bad("A função deve ter até 100 caracteres.");if(v.email&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)||v.email.length>254))throw bad("Informe um e-mail válido.");if(v.phone&&v.phone.length>40)throw bad("O telefone deve ter até 40 caracteres.");}
function pageArgs(limit,offset){return{limit:Math.max(1,Math.min(100,Number.parseInt(limit,10)||100)),offset:Math.max(0,Number.parseInt(offset,10)||0)};}
function text(v){return typeof v==="string"?v.trim():"";}
function audit(db,c,u,a,id){db.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),c,u,`employee.${a}`,"employee",id);}
function bad(message){const e=new Error(message);e.status=400;return e;}
