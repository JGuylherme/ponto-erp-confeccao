import { randomUUID } from "node:crypto";

const STAGES=new Set(["sewing","finishing"]);
export class FacadeService{
  constructor(database){this.database=database;}
  suppliers(companyId){return this.database.prepare("SELECT id,json_extract(payload,'$.name') AS name,json_extract(payload,'$.type') AS type FROM records WHERE company_id=? AND collection='suppliers' AND lower(json_extract(payload,'$.type')) LIKE '%facção%' ORDER BY name COLLATE NOCASE").all(companyId);}
  list(companyId,options={}){const paged=options.page!==undefined||options.pageSize!==undefined;const page=Math.max(1,Math.floor(Number(options.page)||1));const pageSize=Math.max(1,Math.min(100,Math.floor(Number(options.pageSize)||50)));const orderBy={id:"b.id",supplier:"json_extract(s.payload,'$.name')",dueDate:"b.due_date",stage:"b.stage",status:"b.status",sentAt:"b.sent_at",product:"json_extract(pr.payload,'$.name')"}[options.sort]??"b.due_date";const direction=String(options.direction).toLowerCase()==="desc"?"DESC":"ASC";const items=this.database.prepare(`
    SELECT b.id,b.production_order_id AS productionOrderId,b.supplier_id AS supplierId,
      json_extract(s.payload,'$.name') AS supplier,b.stage,b.due_date AS dueDate,b.status,b.sent_at AS sentAt,
      p.product_id AS productId,json_extract(pr.payload,'$.name') AS product,
      SUM(bl.sent_quantity) AS sentQuantity,
      SUM(COALESCE(ret.returned,0)) AS returnedQuantity,
      SUM(COALESCE(ret.approved,0)) AS approvedQuantity,
      SUM(COALESCE(ret.rejected,0)) AS rejectedQuantity,
      SUM(COALESCE(ret.cost,0)) AS serviceCost
    FROM facade_batches b JOIN records s ON s.id=b.supplier_id AND s.company_id=b.company_id AND s.collection='suppliers'
    JOIN production_orders p ON p.id=b.production_order_id AND p.company_id=b.company_id
    JOIN records pr ON pr.id=p.product_id AND pr.company_id=p.company_id
    JOIN facade_batch_lines bl ON bl.batch_id=b.id AND bl.company_id=b.company_id
    LEFT JOIN (SELECT rl.batch_line_id,SUM(rl.approved_quantity+rl.rejected_quantity) AS returned,SUM(rl.approved_quantity) AS approved,SUM(rl.rejected_quantity) AS rejected,SUM((rl.approved_quantity+rl.rejected_quantity)*fr.service_unit_cost) AS cost FROM facade_return_lines rl JOIN facade_returns fr ON fr.id=rl.return_id AND fr.company_id=rl.company_id GROUP BY rl.batch_line_id) ret ON ret.batch_line_id=bl.id
    WHERE b.company_id=? GROUP BY b.id ORDER BY CASE b.status WHEN 'returned' THEN 2 ELSE 1 END,${orderBy} ${direction},b.sent_at DESC ${paged?"LIMIT ? OFFSET ?":""}
  `).all(...(paged?[companyId,pageSize,(page-1)*pageSize]:[companyId]));if(!paged)return items;const summary=this.database.prepare(`SELECT COUNT(DISTINCT b.id) AS total,COUNT(DISTINCT CASE WHEN b.status<>'returned' THEN b.id END) AS openBatches,COALESCE(SUM(bl.sent_quantity-COALESCE(ret.returned,0)),0) AS outstanding,COALESCE(SUM(COALESCE(ret.cost,0)),0) AS serviceCost FROM facade_batches b JOIN facade_batch_lines bl ON bl.batch_id=b.id AND bl.company_id=b.company_id LEFT JOIN (SELECT rl.batch_line_id,SUM(rl.approved_quantity+rl.rejected_quantity) AS returned,SUM((rl.approved_quantity+rl.rejected_quantity)*fr.service_unit_cost) AS cost FROM facade_return_lines rl JOIN facade_returns fr ON fr.id=rl.return_id AND fr.company_id=rl.company_id GROUP BY rl.batch_line_id) ret ON ret.batch_line_id=bl.id WHERE b.company_id=?`).get(companyId);return{items,page,pageSize,total:summary.total,summary:{openBatches:summary.openBatches,outstanding:summary.outstanding,serviceCost:round(summary.serviceCost)}};}
  get(companyId,id){const batch=this.list(companyId).find(item=>item.id===id);if(!batch)return null;batch.lines=this.database.prepare(`
    SELECT bl.id AS lineId,bl.variant_id AS variantId,v.sku,v.color,v.size,bl.sent_quantity AS sentQuantity,
      COALESCE(SUM(rl.approved_quantity+rl.rejected_quantity),0) AS returnedQuantity,
      COALESCE(SUM(rl.approved_quantity),0) AS approvedQuantity,COALESCE(SUM(rl.rejected_quantity),0) AS rejectedQuantity
    FROM facade_batch_lines bl JOIN product_variants v ON v.id=bl.variant_id AND v.company_id=bl.company_id
    LEFT JOIN facade_return_lines rl ON rl.batch_line_id=bl.id AND rl.company_id=bl.company_id
    WHERE bl.company_id=? AND bl.batch_id=? GROUP BY bl.id ORDER BY v.sku
  `).all(companyId,id);return batch;}
  create(companyId,userId,input){const {productionOrderId,supplierId,stage,dueDate=null,lines,notes=""}=input??{};
    if(typeof productionOrderId!=="string"||typeof supplierId!=="string"||!STAGES.has(stage)||!Array.isArray(lines)||!lines.length||lines.length>100)throw invalid("Informe OP, facção, etapa e quantidades a enviar.");
    if(!optionalDate(dueDate)||typeof notes!=="string"||notes.length>1000)throw invalid("Confira o prazo e as observações.");
    if(new Set(lines.map(l=>l?.variantId)).size!==lines.length)throw invalid("Cada variação deve aparecer uma vez por envio.");
    const id=`FC-${randomUUID().slice(0,8).toUpperCase()}`;
    this.database.transaction(()=>{
      const order=this.database.prepare("SELECT status FROM production_orders WHERE id=? AND company_id=?").get(productionOrderId,companyId);
      if(!order||order.status!==stage)throw conflict("A OP precisa estar na etapa selecionada para envio à facção.");
      const supplier=this.database.prepare("SELECT json_extract(payload,'$.type') AS type FROM records WHERE id=? AND company_id=? AND collection='suppliers'").get(supplierId,companyId);
      if(!supplier||!String(supplier.type??"").toLocaleLowerCase("pt-BR").includes("facção"))throw invalid("Selecione um parceiro cadastrado como facção.");
      const insertBatch=this.database.prepare("INSERT INTO facade_batches (id,company_id,production_order_id,supplier_id,stage,due_date,notes,created_by) VALUES (?,?,?,?,?,?,?,?)");
      insertBatch.run(id,companyId,productionOrderId,supplierId,stage,dueDate,notes.trim()||null,userId);
      const add=this.database.prepare("INSERT INTO facade_batch_lines (id,company_id,batch_id,variant_id,sent_quantity) VALUES (?,?,?,?,?)");
      for(const line of lines){
        if(typeof line?.variantId!=="string"||!Number.isInteger(line.quantity)||line.quantity<1)throw invalid("Use quantidades inteiras maiores que zero.");
        const opLine=this.database.prepare("SELECT l.planned_quantity AS planned,v.product_id AS productId FROM production_order_lines l JOIN product_variants v ON v.id=l.variant_id AND v.company_id=l.company_id WHERE l.company_id=? AND l.production_order_id=? AND l.variant_id=?").get(companyId,productionOrderId,line.variantId);
        if(!opLine)throw invalid("A variação não faz parte desta OP.");
        const already=this.database.prepare("SELECT COALESCE(SUM(bl.sent_quantity),0) AS quantity FROM facade_batch_lines bl JOIN facade_batches b ON b.id=bl.batch_id AND b.company_id=bl.company_id WHERE b.company_id=? AND b.production_order_id=? AND b.stage=? AND bl.variant_id=?").get(companyId,productionOrderId,stage,line.variantId).quantity;
        if(Number(already)+line.quantity>opLine.planned)throw conflict("O envio excede a quantidade planejada para esta etapa da OP.");
        add.run(randomUUID(),companyId,id,line.variantId,line.quantity);
      }
      audit(this.database,companyId,userId,"sent",id);
    })();return this.get(companyId,id);
  }
  receive(companyId,userId,batchId,input){const {returnDate,serviceUnitCost,lines,notes=""}=input??{};
    if(!validDate(returnDate)||!Number.isFinite(serviceUnitCost)||serviceUnitCost<0||Math.abs(serviceUnitCost*100-Math.round(serviceUnitCost*100))>1e-7||!Array.isArray(lines)||!lines.length||typeof notes!=="string"||notes.length>1000)throw invalid("Informe data, custo por peça e quantidades recebidas válidos.");
    if(new Set(lines.map(l=>l?.lineId)).size!==lines.length)throw invalid("Cada item deve aparecer uma vez no retorno.");
    return this.database.transaction(()=>{
      const batch=this.get(companyId,batchId);if(!batch)throw missing();if(batch.status==="returned")throw conflict("Este envio já foi recebido integralmente.");
      const returnId=randomUUID();this.database.prepare("INSERT INTO facade_returns (id,company_id,batch_id,return_date,service_unit_cost,notes,created_by) VALUES (?,?,?,?,?,?,?)").run(returnId,companyId,batchId,returnDate,serviceUnitCost,notes.trim()||null,userId);
      const add=this.database.prepare("INSERT INTO facade_return_lines (id,company_id,return_id,batch_line_id,approved_quantity,rejected_quantity) VALUES (?,?,?,?,?,?)");
      for(const result of lines){const sent=batch.lines.find(line=>line.lineId===result?.lineId);if(!sent||!Number.isInteger(result.approvedQuantity)||result.approvedQuantity<0||!Number.isInteger(result.rejectedQuantity)||result.rejectedQuantity<0||result.approvedQuantity+result.rejectedQuantity<1||result.approvedQuantity+result.rejectedQuantity>sent.sentQuantity-sent.returnedQuantity)throw invalid("O retorno informado excede a quantidade pendente enviada.");add.run(randomUUID(),companyId,returnId,sent.lineId,result.approvedQuantity,result.rejectedQuantity);}
      const returned=this.get(companyId,batchId);
      const status=returned.lines.every(line=>line.returnedQuantity>=line.sentQuantity)?"returned":"partially_returned";
      this.database.prepare("UPDATE facade_batches SET status=? WHERE id=? AND company_id=?").run(status,batchId,companyId);
      const returnedQuantity=lines.reduce((sum,l)=>sum+l.approvedQuantity+l.rejectedQuantity,0);
      const amount=round(returnedQuantity*serviceUnitCost);
      if(amount>0){this.database.prepare("INSERT INTO financial_entries (id,company_id,entry_type,description,related_type,related_id,amount,due_date,created_by) VALUES (?,?,?,?,?,?,?,?,?)").run(randomUUID(),companyId,"payable",`Serviço de facção · ${batch.supplier} · ${batch.productionOrderId}`,"facade_return",returnId,amount,returnDate,userId);this.database.prepare("UPDATE production_orders SET actual_facade_cost=actual_facade_cost+? WHERE id=? AND company_id=?").run(amount,batch.productionOrderId,companyId);}
      audit(this.database,companyId,userId,"return.recorded",batchId);
      return {batch:this.get(companyId,batchId),returnId,serviceCost:amount};
    })();
  }
  update(companyId,userId,batchId,input){
    const {dueDate=null,notes=""}=input??{};
    if(!optionalDate(dueDate)||typeof notes!=="string"||notes.length>1000)throw invalid("Confira o prazo e as observações.");
    return this.database.transaction(()=>{
      const batch=this.get(companyId,batchId);if(!batch)throw missing();
      if(batch.status==="returned")throw conflict("Não é possível editar um envio já recebido integralmente.");
      this.database.prepare("UPDATE facade_batches SET due_date=?,notes=? WHERE id=? AND company_id=?").run(dueDate||null,notes.trim()||null,batchId,companyId);
      audit(this.database,companyId,userId,"updated",batchId);
      return this.get(companyId,batchId);
    })();
  }
  cancel(companyId,userId,batchId){
    return this.database.transaction(()=>{
      const batch=this.get(companyId,batchId);if(!batch)throw missing();
      if(batch.status!=="sent"||batch.returnedQuantity>0)throw conflict("Apenas envios sem retorno registrado podem ser cancelados.");
      this.database.prepare("DELETE FROM facade_batch_lines WHERE batch_id=? AND company_id=?").run(batchId,companyId);
      this.database.prepare("DELETE FROM facade_batches WHERE id=? AND company_id=?").run(batchId,companyId);
      audit(this.database,companyId,userId,"cancelled",batchId);
      return {id:batchId,cancelled:true};
    })();
  }
}
function audit(db,companyId,userId,action,id){db.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),companyId,userId,action,"facade_batch",id);}
function round(n){return Math.round((Number(n)+Number.EPSILON)*100)/100;}
function validDate(value){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(`${value}T00:00:00.000Z`);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;}
function optionalDate(value){return value==null||value===""||validDate(value);}
function invalid(message){const error=new Error(message);error.status=400;return error;}
function conflict(message){const error=new Error(message);error.status=409;return error;}
function missing(){const error=new Error("Envio para facção não encontrado.");error.status=404;return error;}
