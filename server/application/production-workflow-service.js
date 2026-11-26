import { randomUUID } from "node:crypto";

const TYPES=new Set(["planning","separation","cutting","sewing","finishing","quality","custom"]);
export class ProductionWorkflowService{
  constructor(database){this.database=database;}
  list(companyId){let rows=this.database.prepare("SELECT stage_key AS stageKey,label,stage_type AS stageType,position,enabled FROM production_stage_definitions WHERE company_id=? ORDER BY position").all(companyId);if(rows.length)return rows;const defaults=[["planning","Planejamento","planning"],["separation","Separação de materiais","separation"],["cutting","Corte","cutting"],["sewing","Costura","sewing"],["finishing","Acabamento","finishing"],["quality","Revisão de qualidade","quality"]];this.database.transaction(()=>{const add=this.database.prepare("INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position) VALUES (?,?,?,?,?,?)");defaults.forEach(([key,label,type],i)=>add.run(randomUUID(),companyId,key,label,type,i+1));})();return this.database.prepare("SELECT stage_key AS stageKey,label,stage_type AS stageType,position,enabled FROM production_stage_definitions WHERE company_id=? ORDER BY position").all(companyId);}
  save(companyId,userId,steps){
    if(!Array.isArray(steps)||steps.length<3||steps.length>20)throw bad("O fluxo precisa ter entre 3 e 20 etapas.");
    const normalized=steps.map((s,index)=>({stageKey:text(s.stageKey),label:text(s.label),stageType:text(s.stageType),position:index+1,enabled:s.enabled!==false}));
    if(normalized.some(s=>!/^[-a-z0-9_]{2,40}$/.test(s.stageKey)||!s.label||s.label.length>80||!TYPES.has(s.stageType)))throw bad("Confira os nomes, chaves e tipos das etapas.");
    if(new Set(normalized.map(s=>s.stageKey)).size!==normalized.length)throw bad("As chaves das etapas devem ser únicas.");
    if(normalized.filter(s=>s.stageType==="planning"&&s.enabled).length!==1||normalized.filter(s=>s.stageType==="quality"&&s.enabled).length!==1)throw bad("Mantenha uma etapa de planejamento e uma de qualidade ativas.");
    if(normalized[0].stageType!=="planning"||normalized.at(-1).stageType!=="quality")throw bad("Planejamento deve ser a primeira etapa e qualidade a última.");
    const open=this.database.prepare("SELECT current_stage_key AS stageKey FROM production_orders WHERE company_id=? AND status NOT IN ('completed','cancelled')").all(companyId);
    for(const order of open)if(!normalized.some(s=>s.stageKey===order.stageKey&&s.enabled))throw conflict(`A etapa ${order.stageKey} está sendo usada por uma OP aberta.`);
    this.database.transaction(()=>{
      this.database.prepare("DELETE FROM production_stage_definitions WHERE company_id=?").run(companyId);
      const insert=this.database.prepare("INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position,enabled) VALUES (?,?,?,?,?,?,?)");
      for(const s of normalized)insert.run(randomUUID(),companyId,s.stageKey,s.label,s.stageType,s.position,Number(s.enabled));
      this.database.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),companyId,userId,"workflow.updated","production_workflow",companyId);
    })();
    return this.list(companyId);
  }
}
function text(value){return typeof value==="string"?value.trim():"";}
function bad(message){const e=new Error(message);e.status=400;return e;}
function conflict(message){const e=new Error(message);e.status=409;return e;}
