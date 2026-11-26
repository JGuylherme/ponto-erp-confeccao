import { randomUUID } from "node:crypto";

export class SupplierService{
  constructor(database){this.database=database;}
  history(companyId,supplierId){
    const supplier=this.database.prepare("SELECT id,payload FROM records WHERE id=? AND company_id=? AND collection='suppliers'").get(supplierId,companyId);
    if(!supplier)return null;
    const purchases=this.database.prepare(`
      SELECT p.id,p.status,p.created_at AS createdAt,p.received_at AS receivedAt,
        p.expected_date AS expectedDate,p.due_date AS dueDate,p.reference,
        COALESCE(SUM(l.quantity*l.unit_cost),0) AS total
      FROM purchases p LEFT JOIN purchase_lines l ON l.purchase_id=p.id AND l.company_id=p.company_id
      WHERE p.company_id=? AND p.supplier_id=? GROUP BY p.id ORDER BY p.created_at DESC
    `).all(companyId,supplierId).map(purchase=>({...purchase,total:round(purchase.total),lines:this.database.prepare(`
      SELECT l.material_id AS materialId,json_extract(m.payload,'$.name') AS material,
        l.quantity,l.received_quantity AS receivedQuantity,l.unit_cost AS unitCost
      FROM purchase_lines l JOIN records m ON m.id=l.material_id AND m.company_id=l.company_id AND m.collection='materials'
      WHERE l.company_id=? AND l.purchase_id=? ORDER BY material COLLATE NOCASE
    `).all(companyId,purchase.id).map(line=>({...line,unitCost:round(line.unitCost)}))}));
    const prices=this.database.prepare(`
      SELECT l.material_id AS materialId,json_extract(m.payload,'$.name') AS material,
        MIN(l.unit_cost) AS lowestPrice,MAX(l.unit_cost) AS highestPrice,
        AVG(l.unit_cost) AS averagePrice,COUNT(*) AS purchaseCount
      FROM purchase_lines l JOIN purchases p ON p.id=l.purchase_id AND p.company_id=l.company_id
      JOIN records m ON m.id=l.material_id AND m.company_id=l.company_id AND m.collection='materials'
      WHERE l.company_id=? AND p.supplier_id=? GROUP BY l.material_id ORDER BY material COLLATE NOCASE
    `).all(companyId,supplierId).map(row=>({...row,lowestPrice:round(row.lowestPrice),highestPrice:round(row.highestPrice),averagePrice:round(row.averagePrice)}));
    const summary=this.database.prepare(`
      SELECT COUNT(DISTINCT p.id) AS purchaseCount,COALESCE(SUM(l.quantity*l.unit_cost),0) AS totalSpent,
        AVG(CASE WHEN p.received_at IS NOT NULL THEN julianday(p.received_at)-julianday(p.created_at) END) AS averageLeadDays
      FROM purchases p LEFT JOIN purchase_lines l ON l.purchase_id=p.id AND l.company_id=p.company_id
      WHERE p.company_id=? AND p.supplier_id=?
    `).get(companyId,supplierId);
    const evaluations=this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='supplier_evaluations'").get()?this.evaluations(companyId,supplierId):{summary:{},items:[]};
    return {supplier:{id:supplier.id,...JSON.parse(supplier.payload)},summary:{...summary,totalSpent:round(summary.totalSpent),averageLeadDays:summary.averageLeadDays===null?null:Math.round(summary.averageLeadDays*10)/10,...evaluations.summary},prices,purchases,evaluations:evaluations.items};
  }
  evaluations(companyId,supplierId){const supplier=this.database.prepare("SELECT id FROM records WHERE id=? AND company_id=? AND collection='suppliers'").get(supplierId,companyId);if(!supplier)return null;const items=this.database.prepare("SELECT id,rating,on_time AS onTime,quality,notes,evaluated_at AS evaluatedAt FROM supplier_evaluations WHERE company_id=? AND supplier_id=? ORDER BY evaluated_at DESC,id DESC").all(companyId,supplierId);const summary=this.database.prepare("SELECT COUNT(*) AS evaluationCount,ROUND(AVG(rating),2) AS averageRating,ROUND(AVG(quality),2) AS averageQuality,ROUND(AVG(on_time)*100,1) AS onTimeRate FROM supplier_evaluations WHERE company_id=? AND supplier_id=?").get(companyId,supplierId);return{items,summary};}
  evaluate(companyId,userId,supplierId,input){const rating=Number(input?.rating),quality=Number(input?.quality),onTime=input?.onTime===true?1:input?.onTime===false?0:null;const notes=typeof input?.notes==="string"?input.notes.trim():"";if(!Number.isInteger(rating)||rating<1||rating>5||!Number.isInteger(quality)||quality<1||quality>5||onTime===null||notes.length>1000)throw invalid("Informe avaliação e qualidade de 1 a 5, além da pontualidade.");const id=randomUUID();this.database.transaction(()=>{const supplier=this.database.prepare("SELECT id FROM records WHERE id=? AND company_id=? AND collection='suppliers'").get(supplierId,companyId);if(!supplier)throw invalid("Fornecedor não encontrado.");this.database.prepare("INSERT INTO supplier_evaluations (id,company_id,supplier_id,rating,on_time,quality,notes,created_by) VALUES (?,?,?,?,?,?,?,?)").run(id,companyId,supplierId,rating,onTime,quality,notes||null,userId);this.database.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),companyId,userId,"supplier.evaluated","supplier",supplierId);})();return this.evaluations(companyId,supplierId);}
}
function round(value){return Math.round((Number(value)+Number.EPSILON)*100)/100;}
function invalid(message){const e=new Error(message);e.status=400;return e;}
