import { randomUUID } from "node:crypto";

export class SalesOrderService {
  constructor(database) {
    this.database = database;
  }

  list(companyId, options = {}) {
    const { limit, offset } = pageOptions(options);const sortExpression={orderDate:"o.order_date",customer:"c.name",status:"o.status",id:"o.id"}[options.sort]??"o.order_date";const sortDirection=String(options.direction).toLowerCase()==="asc"?"ASC":"DESC";
    const rows = this.database.prepare(`
      SELECT o.id,o.customer_id AS customerId,c.name AS customer,o.status,o.is_quote AS isQuote,o.order_date AS orderDate,
        o.due_date AS dueDate,o.quote_valid_until AS quoteValidUntil,o.notes,o.created_at AS createdAt,
        o.discount_amount AS discountAmount,o.freight_amount AS freightAmount,o.payment_method AS paymentMethod,
        o.installment_count AS installmentCount,o.shipping_carrier AS shippingCarrier,o.tracking_code AS trackingCode,
        o.delivery_proof AS deliveryProof,o.shipped_at AS shippedAt,o.delivered_at AS deliveredAt,
        o.representative_id AS representativeId,r.name AS representative,
        COALESCE(SUM(l.quantity),0) AS quantity,
        COALESCE(SUM(l.quantity*l.unit_price),0) AS subtotal,
        COALESCE(SUM(l.quantity*l.unit_cost),0) AS totalCost,
        COALESCE(MIN(l.cost_complete),0) AS costComplete,
        COALESCE(SUM(l.delivered_quantity),0) AS deliveredQuantity,
        COALESCE(SUM(CASE WHEN o.status='draft' THEN 0 ELSE l.quantity-l.reserved_quantity END),0) AS productionQuantity,
        COALESCE(fin.amount,0) AS receivableAmount,COALESCE(fin.paid,0) AS receivablePaid
      FROM sales_orders o
      JOIN customers c ON c.id=o.customer_id AND c.company_id=o.company_id
      LEFT JOIN sales_order_lines l ON l.sales_order_id=o.id AND l.company_id=o.company_id
      LEFT JOIN sales_representatives r ON r.id=o.representative_id AND r.company_id=o.company_id
      LEFT JOIN (SELECT i.sales_order_id,i.company_id,SUM(f.amount) AS amount,SUM(f.paid_amount) AS paid FROM sales_installments i JOIN financial_entries f ON f.id=i.financial_entry_id AND f.company_id=i.company_id WHERE f.entry_type='receivable' GROUP BY i.sales_order_id,i.company_id) fin ON fin.sales_order_id=o.id AND fin.company_id=o.company_id
      WHERE o.company_id=? GROUP BY o.id ORDER BY ${sortExpression} ${sortDirection},o.created_at DESC LIMIT ? OFFSET ?
    `).all(companyId,limit,offset).map((order)=>{
      order.subtotal=round(order.subtotal);
      order.isQuote=Number(order.isQuote)===1;
      order.total=round(order.subtotal-order.discountAmount+order.freightAmount);
      order.totalCost=round(order.totalCost);
      order.costComplete=Number(order.costComplete)===1;
      order.estimatedProfit=order.costComplete?round(order.total-order.totalCost):null;
      order.receivableBalance=round(order.receivableAmount-order.receivablePaid);
      return order;
    });
    const total=this.database.prepare("SELECT COUNT(*) AS total FROM sales_orders WHERE company_id=?").get(companyId).total;
    return {items:rows,page:offset/limit+1,pageSize:limit,total};
  }

  get(companyId, orderId) {
    const order = this.database.prepare(`
      SELECT o.id,o.customer_id AS customerId,c.name AS customer,o.status,o.is_quote AS isQuote,o.order_date AS orderDate,
        o.due_date AS dueDate,o.quote_valid_until AS quoteValidUntil,o.notes,o.created_at AS createdAt,
        o.discount_amount AS discountAmount,o.freight_amount AS freightAmount,o.payment_method AS paymentMethod,
        o.installment_count AS installmentCount,o.shipping_carrier AS shippingCarrier,o.tracking_code AS trackingCode,
        o.delivery_proof AS deliveryProof,o.shipped_at AS shippedAt,o.delivered_at AS deliveredAt,
        o.representative_id AS representativeId,r.name AS representative,
        COALESCE(fin.amount,0) AS receivableAmount,COALESCE(fin.paid,0) AS receivablePaid
      FROM sales_orders o JOIN customers c ON c.id=o.customer_id AND c.company_id=o.company_id
      LEFT JOIN sales_representatives r ON r.id=o.representative_id AND r.company_id=o.company_id
      LEFT JOIN (SELECT i.sales_order_id,i.company_id,SUM(f.amount) AS amount,SUM(f.paid_amount) AS paid FROM sales_installments i JOIN financial_entries f ON f.id=i.financial_entry_id AND f.company_id=i.company_id WHERE f.entry_type='receivable' GROUP BY i.sales_order_id,i.company_id) fin ON fin.sales_order_id=o.id AND fin.company_id=o.company_id
      WHERE o.company_id=? AND o.id=?
    `).get(companyId, orderId);
    if (!order) return null;
    order.isQuote=Number(order.isQuote)===1;
    order.lines = this.database.prepare(`
      SELECT l.id,l.variant_id AS variantId,v.product_id AS productId,v.sku,v.color,v.size,
        json_extract(p.payload,'$.name') AS product,l.quantity,l.delivered_quantity AS deliveredQuantity,
        l.reserved_quantity AS reservedQuantity,l.quantity-l.delivered_quantity AS remainingQuantity,
        l.reserved_quantity-l.delivered_quantity AS availableForDelivery,l.unit_price AS unitPrice,l.unit_cost AS unitCost,
        l.material_unit_cost AS materialUnitCost,l.labor_unit_cost AS laborUnitCost,l.facade_unit_cost AS facadeUnitCost,l.other_unit_cost AS otherUnitCost,
        l.quantity*l.unit_price AS total,l.quantity*l.unit_cost AS totalCost,l.cost_complete AS costComplete
      FROM sales_order_lines l JOIN product_variants v ON v.id=l.variant_id AND v.company_id=l.company_id
      JOIN records p ON p.id=v.product_id AND p.company_id=v.company_id AND p.collection='products'
      WHERE l.company_id=? AND l.sales_order_id=? ORDER BY product,v.color,v.size
    `).all(companyId, orderId);
    order.subtotal = round(order.lines.reduce((sum,line)=>sum+line.total,0));
    order.total = round(order.subtotal-order.discountAmount+order.freightAmount);
    order.totalCost = round(order.lines.reduce((sum,line)=>sum+line.totalCost,0));
    order.costComplete=order.lines.length>0&&order.lines.every(line=>line.costComplete===1);
    order.estimatedProfit = order.costComplete?round(order.total-order.totalCost):null;
    order.receivableBalance=round(order.receivableAmount-order.receivablePaid);
    order.installments=this.database.prepare("SELECT i.installment_number AS installmentNumber,i.amount,i.due_date AS dueDate,f.paid_amount AS paidAmount,f.amount-f.paid_amount AS balance,f.id AS financialEntryId FROM sales_installments i JOIN financial_entries f ON f.id=i.financial_entry_id AND f.company_id=i.company_id WHERE i.company_id=? AND i.sales_order_id=? ORDER BY i.installment_number").all(companyId,orderId);
    order.shipments=this.shipments(companyId,orderId);
    order.quantity = order.lines.reduce((sum,line)=>sum+line.quantity,0);
    order.deliveredQuantity = order.lines.reduce((sum,line)=>sum+line.deliveredQuantity,0);
    order.productionQuantity = order.status==="draft"?0:order.lines.reduce((sum,line)=>sum+line.quantity-line.reservedQuantity,0);
    return order;
  }

  shipments(companyId,orderId){
    return this.database.prepare("SELECT id,carrier,tracking_code AS trackingCode,proof_reference AS proofReference,shipped_at AS shippedAt,delivered_at AS deliveredAt,notes FROM sales_shipments WHERE company_id=? AND sales_order_id=? ORDER BY shipped_at DESC").all(companyId,orderId);
  }

  create(companyId, userId, input) {
    const customerId = input?.customerId;
    const lines = input?.lines;
    const orderDate = input?.orderDate;
    const dueDate = input?.dueDate || null;
    const notes = input?.notes ?? "";
    const isQuote=input?.isQuote===true;
    const quoteValidUntil=input?.quoteValidUntil||null;
    const discountAmount=Number(input?.discountAmount??0);
    const freightAmount=Number(input?.freightAmount??0);
    const paymentMethod=optionalText(input?.paymentMethod,80);
    const installmentCount=Number(input?.installmentCount??1);
    const representativeId=input?.representativeId||null;
    if (typeof customerId !== "string" || !Array.isArray(lines) || !lines.length || lines.length > 200)
      throw invalid("Selecione o cliente e ao menos uma variação.");
    if (!validDate(orderDate) || !optionalDate(dueDate) || !optionalDate(quoteValidUntil) || typeof notes !== "string" || notes.length > 2000)
      throw invalid("Confira as datas e as observações do pedido.");
    if(!moneyValue(discountAmount)||!moneyValue(freightAmount)||!Number.isInteger(installmentCount)||installmentCount<1||installmentCount>24||(!isQuote&&installmentCount>1&&!dueDate))
      throw invalid("Confira desconto, frete, parcelas e vencimento.");
    if (new Set(lines.map((line)=>line?.variantId)).size !== lines.length)
      throw invalid("Cada variação deve aparecer apenas uma vez no pedido.");

    const id = `PV-${randomUUID().slice(0,8).toUpperCase()}`;
    this.database.transaction(()=>{
      const customer=this.database.prepare("SELECT id FROM customers WHERE id=? AND company_id=? AND active=1").get(customerId,companyId);
      if (!customer) throw invalid("O cliente não existe ou está inativo.");
      if(representativeId&&!this.database.prepare("SELECT id FROM sales_representatives WHERE id=? AND company_id=? AND active=1").get(representativeId,companyId))throw invalid("Selecione um representante ativo desta empresa.");
      this.database.prepare("INSERT INTO sales_orders (id,company_id,customer_id,order_date,due_date,notes,created_by,is_quote,quote_valid_until,discount_amount,freight_amount,payment_method,installment_count,representative_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(id,companyId,customerId,orderDate,dueDate,notes.trim()||null,userId,Number(isQuote),quoteValidUntil,discountAmount,freightAmount,paymentMethod,installmentCount,representativeId);
      const insert=this.database.prepare("INSERT INTO sales_order_lines (id,company_id,sales_order_id,variant_id,quantity,unit_price,unit_cost,cost_complete,material_unit_cost,labor_unit_cost,other_unit_cost) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
      for (const line of lines) {
        if (typeof line?.variantId!=="string" || !Number.isInteger(line.quantity) || line.quantity<1)
          throw invalid("Informe quantidade e preço válidos em cada item.");
        const variant=this.database.prepare(`SELECT v.id,p.payload FROM product_variants v JOIN records p ON p.id=v.product_id AND p.company_id=v.company_id AND p.collection='products' WHERE v.id=? AND v.company_id=? AND v.active=1`).get(line.variantId,companyId);
        if (!variant) throw invalid("Uma variação não pertence à empresa ou está inativa.");
        const product=JSON.parse(variant.payload);
        const catalogPrice=Number(product?.price);
        if (!Number.isFinite(catalogPrice)||catalogPrice<0||!twoDecimals(catalogPrice))
          throw invalid("Defina um preço de venda válido no cadastro do produto.");
        const costing=this.database.prepare(`SELECT r.id AS recipeId,COALESCE(SUM(rl.quantity_per_piece*COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0)),0) AS materialCost,COALESCE(r.labor_cost_per_piece,0) AS laborCost,COALESCE((SELECT SUM(cost_per_piece) FROM product_recipe_cost_lines c WHERE c.company_id=r.company_id AND c.recipe_id=r.id),0) AS otherCost,COUNT(rl.id) AS lineCount,SUM(CASE WHEN COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0)>0 THEN 1 ELSE 0 END) AS pricedCount FROM product_recipes r LEFT JOIN product_recipe_lines rl ON rl.recipe_id=r.id AND rl.company_id=r.company_id LEFT JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id AND m.collection='materials' WHERE r.company_id=? AND r.product_id=? AND r.status='active' GROUP BY r.id`).get(companyId,product.id) ?? {recipeId:null,materialCost:0,laborCost:0,otherCost:0,lineCount:0,pricedCount:0};
        const costComplete=costing.lineCount>0&&costing.pricedCount===costing.lineCount?1:0;
        const materialCost=round(costing.materialCost);
        const laborCost=round(costing.laborCost);
        const otherCost=round(costing.otherCost);
        const salesLineId=randomUUID();insert.run(salesLineId,companyId,id,line.variantId,line.quantity,catalogPrice,round(materialCost+laborCost+otherCost),costComplete,materialCost,laborCost,otherCost);
        if(costing.recipeId){const snapshot=this.database.prepare("INSERT INTO sales_order_cost_snapshots (id,company_id,sales_order_line_id,recipe_id,component_type,material_id,description,quantity_per_piece,unit_cost,cost_per_piece) VALUES (?,?,?,?,?,?,?,?,?,?)");const materialLines=this.database.prepare("SELECT rl.material_id AS materialId,json_extract(m.payload,'$.name') AS name,rl.quantity_per_piece AS quantityPerPiece,COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0) AS unitCost FROM product_recipe_lines rl JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id WHERE rl.company_id=? AND rl.recipe_id=?").all(companyId,costing.recipeId);for(const component of materialLines)snapshot.run(randomUUID(),companyId,salesLineId,costing.recipeId,"material",component.materialId,component.name,component.quantityPerPiece,component.unitCost,round(component.quantityPerPiece*component.unitCost));if(laborCost>0)snapshot.run(randomUUID(),companyId,salesLineId,costing.recipeId,"labor",null,"Mão de obra",1,laborCost,laborCost);const costLines=this.database.prepare("SELECT category,description,cost_per_piece AS costPerPiece FROM product_recipe_cost_lines WHERE company_id=? AND recipe_id=?").all(companyId,costing.recipeId);for(const component of costLines)snapshot.run(randomUUID(),companyId,salesLineId,costing.recipeId,component.category,null,component.description,1,component.costPerPiece,component.costPerPiece);}
      }
      audit(this.database,companyId,userId,"created",id);
    })();
    return this.get(companyId,id);
  }

  convertQuote(companyId,userId,orderId){
    return this.database.transaction(()=>{
      const order=this.get(companyId,orderId);if(!order)throw missing();
      if(!order.isQuote||order.status!=="draft")throw conflict("Somente orçamentos em aberto podem ser convertidos.");
      if(order.quoteValidUntil&&order.quoteValidUntil<new Date().toISOString().slice(0,10))throw conflict("O orçamento venceu. Atualize a validade antes de convertê-lo.");
      this.database.prepare("UPDATE sales_orders SET is_quote=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(orderId,companyId);
      audit(this.database,companyId,userId,"quote.converted",orderId);
      return this.get(companyId,orderId);
    })();
  }

  confirm(companyId,userId,orderId) {
    return this.database.transaction(()=>{
      const order=this.get(companyId,orderId);
      if (!order) throw missing();
      if (order.status!=="draft") throw conflict("Somente pedidos em rascunho podem ser confirmados.");
      if(order.isQuote)throw conflict("Converta o orçamento em pedido antes de confirmar.");
      if (!order.lines.length || order.subtotal<=0 || order.discountAmount>order.subtotal) throw invalid("O pedido precisa ter valor positivo após o desconto.");
      if(order.installmentCount>1&&!order.dueDate)throw invalid("Informe a data da primeira parcela antes de confirmar.");
      const shortages=new Map();
      const reserveLine=this.database.prepare("UPDATE sales_order_lines SET reserved_quantity=? WHERE id=? AND company_id=?");
      for (const line of order.lines) {
        const stock=this.database.prepare("SELECT stock_on_hand,reserved_quantity FROM product_variants WHERE id=? AND company_id=?").get(line.variantId,companyId);
        const available=Math.max(0,Number(stock?.stock_on_hand??0)-Number(stock?.reserved_quantity??0));
        const reserved=Math.min(line.quantity,available);
        const shortage=line.quantity-reserved;
        if(reserved>0){
          const result=this.database.prepare("UPDATE product_variants SET reserved_quantity=reserved_quantity+? WHERE id=? AND company_id=? AND stock_on_hand-reserved_quantity>=?").run(reserved,line.variantId,companyId,reserved);
          if(!result.changes)throw conflict("O estoque mudou durante a confirmação. Atualize e tente novamente.");
        }
        reserveLine.run(reserved,line.id,companyId);
        if(shortage){const productLines=shortages.get(line.productId)??[];productLines.push({variantId:line.variantId,quantity:shortage,sku:line.sku,color:line.color,size:line.size});shortages.set(line.productId,productLines);}
      }
      this.database.prepare("UPDATE sales_orders SET status='confirmed',updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(orderId,companyId);
      for(const [productId,lines] of shortages){
        const recipe=this.database.prepare("SELECT id, COALESCE(labor_cost_per_piece,0) AS laborCostPerPiece FROM product_recipes WHERE company_id=? AND product_id=? AND status='active'").get(companyId,productId);
        if(!recipe)throw conflict(`Cadastre uma ficha técnica ativa para produzir os itens sem estoque (${lines.map(line=>line.sku).join(", ")}).`);
        const firstStage=this.database.prepare("SELECT stage_key AS stageKey FROM production_stage_definitions WHERE company_id=? AND enabled=1 ORDER BY position LIMIT 1").get(companyId);
        const stageKey=firstStage?.stageKey??"planning";
        const productionId=`OP-${randomUUID().slice(0,8).toUpperCase()}`;
        const quantity=lines.reduce((sum,line)=>sum+line.quantity,0);
        const plannedMaterialCost=round(Number(this.database.prepare("SELECT COALESCE(SUM(rl.quantity_per_piece*COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0)),0) AS amount FROM product_recipe_lines rl JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id WHERE rl.company_id=? AND rl.recipe_id=?").get(companyId,recipe.id).amount)*quantity);
        const plannedLaborCost=round(Number(recipe.laborCostPerPiece||0)*quantity);
        const plannedOtherCost=round(Number(this.database.prepare("SELECT COALESCE(SUM(cost_per_piece),0) AS amount FROM product_recipe_cost_lines WHERE recipe_id=? AND company_id=?").get(recipe.id,companyId).amount)*quantity);
        this.database.prepare("INSERT INTO production_orders (id,company_id,product_id,recipe_id,status,current_stage_key,planned_quantity,priority,due_date,assigned,notes,created_by,sales_order_id,planned_material_cost,planned_labor_cost,planned_other_cost,planned_cost_snapshot_at) VALUES (?,?,?,?, 'planning',?,?,'Normal',?,'Produção interna',?,?,?,?,?,?,CURRENT_TIMESTAMP)")
          .run(productionId,companyId,productId,recipe.id,stageKey,quantity,order.dueDate,`Gerada automaticamente para o pedido ${orderId}.`,userId,orderId,plannedMaterialCost,plannedLaborCost,plannedOtherCost);
        const addLine=this.database.prepare("INSERT INTO production_order_lines (id,company_id,production_order_id,variant_id,planned_quantity) VALUES (?,?,?,?,?)");
        for(const line of lines)addLine.run(randomUUID(),companyId,productionId,line.variantId,line.quantity);
        this.database.prepare("INSERT INTO production_events (id,company_id,production_order_id,user_id,from_status,to_status,stage_key,started_at,notes) VALUES (?,?,?,?,NULL,?,?,CURRENT_TIMESTAMP,?)")
          .run(randomUUID(),companyId,productionId,userId,stageKey,stageKey,`Criada a partir do pedido ${orderId}.`);
        audit(this.database,companyId,userId,"production.created",productionId);
      }
      const installmentCount=Number(order.installmentCount||1);
      const installmentBase=round(order.total/installmentCount);
      let remaining=order.total;
      for(let i=1;i<=installmentCount;i++){
        const amount=i===installmentCount?round(remaining):installmentBase;
        remaining=round(remaining-amount);
        const financialId=randomUUID();
        const relationId=installmentCount===1?orderId:`${orderId}-${String(i).padStart(2,"0")}`;
        const relatedType=installmentCount===1?"sales_order":"sales_order_installment";
        const dueDate=addMonths(order.dueDate,i-1);
        this.database.prepare("INSERT INTO financial_entries (id,company_id,entry_type,description,related_type,related_id,amount,due_date,created_by) VALUES (?,?,?,?,?,?,?,?,?)")
          .run(financialId,companyId,"receivable",`Pedido ${orderId} · parcela ${i}/${installmentCount} · ${order.customer}`,relatedType,relationId,amount,dueDate,userId);
        this.database.prepare("INSERT INTO sales_installments (id,company_id,sales_order_id,installment_number,amount,due_date,financial_entry_id) VALUES (?,?,?,?,?,?,?)")
          .run(randomUUID(),companyId,orderId,i,amount,dueDate,financialId);
      }
      if(order.representativeId){
        const representative=this.database.prepare("SELECT id,commission_rate FROM sales_representatives WHERE id=? AND company_id=? AND active=1").get(order.representativeId,companyId);
        const rate=Number(representative.commission_rate);
        const base=round(order.subtotal-order.discountAmount);
        const amount=round(base*rate/100);
        const commissionId=randomUUID();
        let financialEntryId=null;
        if(amount>0){
          financialEntryId=randomUUID();
          this.database.prepare("INSERT INTO financial_entries (id,company_id,entry_type,description,related_type,related_id,amount,due_date,created_by) VALUES (?,?,?,?,?,?,?,?,?)")
            .run(financialEntryId,companyId,"payable",`Comissão · pedido ${orderId}`,"sales_commission",commissionId,amount,order.dueDate,userId);
        }
        this.database.prepare("INSERT INTO sales_commissions (id,company_id,sales_order_id,representative_id,commission_rate,commission_base,amount,financial_entry_id) VALUES (?,?,?,?,?,?,?,?)")
          .run(commissionId,companyId,orderId,representative.id,rate,base,amount,financialEntryId);
      }
      audit(this.database,companyId,userId,"confirmed",orderId);
      return this.get(companyId,orderId);
    })();
  }

  deliver(companyId,userId,orderId,input) {
    const lines=Array.isArray(input)?input:input?.lines;
    const shipment=input?.shipment??{};
    const carrier=optionalText(shipment.carrier,120);
    const trackingCode=optionalText(shipment.trackingCode,160);
    const proofReference=optionalText(shipment.proofReference,500);
    const shipmentNotes=optionalText(shipment.notes,1000);
    if([carrier,trackingCode,proofReference,shipmentNotes].some(value=>value===false))throw invalid("Confira os dados de transporte e comprovante.");
    if (!Array.isArray(lines)||!lines.length) throw invalid("Informe as quantidades que serão entregues.");
    if (new Set(lines.map((line)=>line?.lineId)).size!==lines.length) throw invalid("Um item foi informado mais de uma vez.");
    return this.database.transaction(()=>{
      const order=this.get(companyId,orderId);
      if (!order) throw missing();
      if (!["confirmed","partially_delivered"].includes(order.status)) throw conflict("O pedido precisa estar confirmado para registrar entrega.");
      const movement=this.database.prepare("INSERT INTO sales_stock_movements (id,company_id,sales_order_id,variant_id,quantity,user_id) VALUES (?,?,?,?,?,?)");
      const updateLine=this.database.prepare("UPDATE sales_order_lines SET delivered_quantity=delivered_quantity+? WHERE id=? AND company_id=? AND quantity-delivered_quantity>=? AND reserved_quantity-delivered_quantity>=?");
      const updateStock=this.database.prepare("UPDATE product_variants SET stock_on_hand=stock_on_hand-?,reserved_quantity=reserved_quantity-? WHERE id=? AND company_id=? AND stock_on_hand>=? AND reserved_quantity>=?");
      for (const requested of lines) {
        const line=order.lines.find((item)=>item.id===requested?.lineId);
        if (!line || !Number.isInteger(requested.quantity)||requested.quantity<1||requested.quantity>line.availableForDelivery)
          throw invalid("A quantidade informada excede as peças reservadas e disponíveis para entrega.");
        if (!updateLine.run(requested.quantity,line.id,companyId,requested.quantity,requested.quantity).changes) throw conflict("O pedido foi atualizado por outra operação.");
        const variantCost=this.database.prepare("SELECT average_material_cost,average_labor_cost,average_facade_cost,average_other_cost,average_unit_cost FROM product_variants WHERE id=? AND company_id=?").get(line.variantId,companyId);
        const previousQty=Number(line.deliveredQuantity);
        const cumulative=previousQty+requested.quantity;
        const hasActualCost=Number(variantCost.average_unit_cost)>0;
        const nextMaterial=hasActualCost?weighted(line.materialUnitCost,previousQty,variantCost.average_material_cost,requested.quantity):line.materialUnitCost;
        const nextLabor=hasActualCost?weighted(line.laborUnitCost,previousQty,variantCost.average_labor_cost,requested.quantity):line.laborUnitCost;
        const nextFacade=hasActualCost?weighted(line.facadeUnitCost??0,previousQty,variantCost.average_facade_cost,requested.quantity):Number(line.facadeUnitCost??0);
        const nextOther=hasActualCost?weighted(line.otherUnitCost,previousQty,variantCost.average_other_cost,requested.quantity):line.otherUnitCost;
        const nextCost=round(nextMaterial+nextLabor+nextFacade+nextOther);
        this.database.prepare("UPDATE sales_order_lines SET unit_cost=?,material_unit_cost=?,labor_unit_cost=?,facade_unit_cost=?,other_unit_cost=?,cost_complete=CASE WHEN cost_complete=1 OR ?>0 THEN 1 ELSE 0 END WHERE id=? AND company_id=?")
          .run(nextCost,nextMaterial,nextLabor,nextFacade,nextOther,variantCost.average_unit_cost,line.id,companyId);
        if (!updateStock.run(requested.quantity,requested.quantity,line.variantId,companyId,requested.quantity,requested.quantity).changes)
          throw conflict(`Estoque reservado insuficiente para ${line.sku}.`);
        movement.run(randomUUID(),companyId,orderId,line.variantId,requested.quantity,userId);
      }
      const updated=this.get(companyId,orderId);
      const status=updated.deliveredQuantity>=updated.quantity?"delivered":"partially_delivered";
      const deliveredAt=status==="delivered"?new Date().toISOString():null;
      this.database.prepare("UPDATE sales_orders SET status=?,shipping_carrier=COALESCE(?,shipping_carrier),tracking_code=COALESCE(?,tracking_code),delivery_proof=COALESCE(?,delivery_proof),shipped_at=COALESCE(shipped_at,CURRENT_TIMESTAMP),delivered_at=COALESCE(?,delivered_at),updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(status,carrier,trackingCode,proofReference,deliveredAt,orderId,companyId);
      this.database.prepare("INSERT INTO sales_shipments (id,company_id,sales_order_id,carrier,tracking_code,proof_reference,delivered_at,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?)")
        .run(randomUUID(),companyId,orderId,carrier,trackingCode,proofReference,status==="delivered"?deliveredAt:null,shipmentNotes,userId);
      audit(this.database,companyId,userId,"delivery.recorded",orderId);
      return this.get(companyId,orderId);
    })();
  }

  cancel(companyId,userId,orderId) {
    return this.database.transaction(()=>{
      const order=this.get(companyId,orderId);
      if (!order) throw missing();
      if (order.status==="cancelled") throw conflict("O pedido já foi cancelado.");
      if(order.isQuote){this.database.prepare("UPDATE sales_orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(orderId,companyId);audit(this.database,companyId,userId,"quote.cancelled",orderId);return this.get(companyId,orderId);}
      if (order.deliveredQuantity>0) throw conflict("Um pedido com itens entregues não pode ser cancelado.");
      if (order.status!=="draft") {
        const receivables=this.database.prepare("SELECT f.id,f.paid_amount FROM sales_installments i JOIN financial_entries f ON f.id=i.financial_entry_id AND f.company_id=i.company_id WHERE i.company_id=? AND i.sales_order_id=?").all(companyId,orderId);
        if (receivables.some((item)=>item.paid_amount>0)) throw conflict("O pedido tem recebimentos registrados e não pode ser cancelado.");
        const commission=this.database.prepare("SELECT c.id,c.financial_entry_id,f.paid_amount FROM sales_commissions c LEFT JOIN financial_entries f ON f.id=c.financial_entry_id AND f.company_id=c.company_id WHERE c.company_id=? AND c.sales_order_id=?").get(companyId,orderId);
        if(commission?.paid_amount>0)throw conflict("A comissão do pedido já foi paga e impede o cancelamento.");
        const activeProduction=this.database.prepare("SELECT p.id,p.status,sd.stage_type AS stageType FROM production_orders p LEFT JOIN production_stage_definitions sd ON sd.company_id=p.company_id AND sd.stage_key=p.current_stage_key WHERE p.company_id=? AND p.sales_order_id=? AND p.status NOT IN ('completed','cancelled')").all(companyId,orderId);
        for(const linked of activeProduction){
          if(!["planning","separation"].includes(linked.stageType??linked.status))throw conflict("A produção vinculada já começou; conclua a OP antes de cancelar o pedido.");
          this.database.prepare("UPDATE production_orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(linked.id,companyId);
          this.database.prepare("INSERT INTO production_events (id,company_id,production_order_id,user_id,from_status,to_status,notes) VALUES (?,?,?,?,?,'cancelled',?)").run(randomUUID(),companyId,linked.id,userId,linked.status,`Cancelada junto ao pedido ${orderId}.`);
          this.database.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),companyId,userId,"cancelled","production_order",linked.id);
        }
        for (const line of order.lines) {
          const held=Math.max(0,line.reservedQuantity-line.deliveredQuantity);
          if(held>0){this.database.prepare("UPDATE product_variants SET reserved_quantity=reserved_quantity-? WHERE id=? AND company_id=? AND reserved_quantity>=?").run(held,line.variantId,companyId,held);this.database.prepare("UPDATE sales_order_lines SET reserved_quantity=delivered_quantity WHERE id=? AND company_id=?").run(line.id,companyId);}
        }
        this.database.prepare("DELETE FROM sales_installments WHERE company_id=? AND sales_order_id=?").run(companyId,orderId);
        this.database.prepare("DELETE FROM financial_entries WHERE company_id=? AND id IN (SELECT id FROM financial_entries WHERE company_id=? AND related_type IN ('sales_order','sales_order_installment') AND (related_id=? OR related_id LIKE ?))").run(companyId,companyId,orderId,`${orderId}-%`);
        if(commission){this.database.prepare("DELETE FROM sales_commissions WHERE id=? AND company_id=?").run(commission.id,companyId);if(commission.financial_entry_id)this.database.prepare("DELETE FROM financial_entries WHERE id=? AND company_id=?").run(commission.financial_entry_id,companyId);}
      }
      this.database.prepare("UPDATE sales_orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(orderId,companyId);
      audit(this.database,companyId,userId,"cancelled",orderId);
      return this.get(companyId,orderId);
    })();
  }

  update(companyId,userId,orderId,input){
    const customerId=input?.customerId;
    const lines=input?.lines;
    const orderDate=input?.orderDate;
    const dueDate=input?.dueDate||null;
    const notes=input?.notes??"";
    const isQuote=input?.isQuote===true;
    const quoteValidUntil=input?.quoteValidUntil||null;
    const discountAmount=Number(input?.discountAmount??0);
    const freightAmount=Number(input?.freightAmount??0);
    const paymentMethod=optionalText(input?.paymentMethod,80);
    const installmentCount=Number(input?.installmentCount??1);
    const representativeId=input?.representativeId||null;
    if(typeof customerId!=="string"||!Array.isArray(lines)||!lines.length||lines.length>200)throw invalid("Selecione o cliente e ao menos uma variação.");
    if(!validDate(orderDate)||!optionalDate(dueDate)||!optionalDate(quoteValidUntil)||typeof notes!=="string"||notes.length>2000)throw invalid("Confira as datas e as observações do pedido.");
    if(!moneyValue(discountAmount)||!moneyValue(freightAmount)||!Number.isInteger(installmentCount)||installmentCount<1||installmentCount>24||(!isQuote&&installmentCount>1&&!dueDate))throw invalid("Confira desconto, frete, parcelas e vencimento.");
    if(new Set(lines.map(l=>l?.variantId)).size!==lines.length)throw invalid("Cada variação deve aparecer apenas uma vez no pedido.");
    return this.database.transaction(()=>{
      const current=this.get(companyId,orderId);
      if(!current)throw missing();
      if(current.status!=="draft")throw conflict("Somente pedidos ou orçamentos em rascunho podem ser editados.");
      const customer=this.database.prepare("SELECT id FROM customers WHERE id=? AND company_id=? AND active=1").get(customerId,companyId);
      if(!customer)throw invalid("O cliente não existe ou está inativo.");
      if(representativeId&&!this.database.prepare("SELECT id FROM sales_representatives WHERE id=? AND company_id=? AND active=1").get(representativeId,companyId))throw invalid("Selecione um representante ativo desta empresa.");
      this.database.prepare("UPDATE sales_orders SET customer_id=?,order_date=?,due_date=?,notes=?,is_quote=?,quote_valid_until=?,discount_amount=?,freight_amount=?,payment_method=?,installment_count=?,representative_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?")
        .run(customerId,orderDate,dueDate,notes.trim()||null,Number(isQuote),quoteValidUntil,discountAmount,freightAmount,paymentMethod,installmentCount,representativeId,orderId,companyId);
      const oldLines=this.database.prepare("SELECT id FROM sales_order_lines WHERE sales_order_id=? AND company_id=?").all(orderId,companyId);
      for(const oldLine of oldLines)this.database.prepare("DELETE FROM sales_order_cost_snapshots WHERE sales_order_line_id=? AND company_id=?").run(oldLine.id,companyId);
      this.database.prepare("DELETE FROM sales_order_lines WHERE sales_order_id=? AND company_id=?").run(orderId,companyId);
      const insert=this.database.prepare("INSERT INTO sales_order_lines (id,company_id,sales_order_id,variant_id,quantity,unit_price,unit_cost,cost_complete,material_unit_cost,labor_unit_cost,other_unit_cost) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
      for(const line of lines){
        if(typeof line?.variantId!=="string"||!Number.isInteger(line.quantity)||line.quantity<1)throw invalid("Informe quantidade e preço válidos em cada item.");
        const variant=this.database.prepare("SELECT v.id,p.payload FROM product_variants v JOIN records p ON p.id=v.product_id AND p.company_id=v.company_id AND p.collection='products' WHERE v.id=? AND v.company_id=? AND v.active=1").get(line.variantId,companyId);
        if(!variant)throw invalid("Uma variação não pertence à empresa ou está inativa.");
        const product=JSON.parse(variant.payload);
        const catalogPrice=Number(product?.price);
        if(!Number.isFinite(catalogPrice)||catalogPrice<0||!twoDecimals(catalogPrice))throw invalid("Defina um preço de venda válido no cadastro do produto.");
        const costing=this.database.prepare(`SELECT r.id AS recipeId,COALESCE(SUM(rl.quantity_per_piece*COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0)),0) AS materialCost,COALESCE(r.labor_cost_per_piece,0) AS laborCost,COALESCE((SELECT SUM(cost_per_piece) FROM product_recipe_cost_lines c WHERE c.company_id=r.company_id AND c.recipe_id=r.id),0) AS otherCost,COUNT(rl.id) AS lineCount,SUM(CASE WHEN COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0)>0 THEN 1 ELSE 0 END) AS pricedCount FROM product_recipes r LEFT JOIN product_recipe_lines rl ON rl.recipe_id=r.id AND rl.company_id=r.company_id LEFT JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id AND m.collection='materials' WHERE r.company_id=? AND r.product_id=? AND r.status='active' GROUP BY r.id`).get(companyId,product.id) ?? {recipeId:null,materialCost:0,laborCost:0,otherCost:0,lineCount:0,pricedCount:0};
        const costComplete=costing.lineCount>0&&costing.pricedCount===costing.lineCount?1:0;
        const materialCost=round(costing.materialCost);const laborCost=round(costing.laborCost);const otherCost=round(costing.otherCost);
        const salesLineId=randomUUID();insert.run(salesLineId,companyId,orderId,line.variantId,line.quantity,catalogPrice,round(materialCost+laborCost+otherCost),costComplete,materialCost,laborCost,otherCost);
        if(costing.recipeId){const snapshot=this.database.prepare("INSERT INTO sales_order_cost_snapshots (id,company_id,sales_order_line_id,recipe_id,component_type,material_id,description,quantity_per_piece,unit_cost,cost_per_piece) VALUES (?,?,?,?,?,?,?,?,?,?)");const materialLines=this.database.prepare("SELECT rl.material_id AS materialId,json_extract(m.payload,'$.name') AS name,rl.quantity_per_piece AS quantityPerPiece,COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0) AS unitCost FROM product_recipe_lines rl JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id WHERE rl.company_id=? AND rl.recipe_id=?").all(companyId,costing.recipeId);for(const component of materialLines)snapshot.run(randomUUID(),companyId,salesLineId,costing.recipeId,"material",component.materialId,component.name,component.quantityPerPiece,component.unitCost,round(component.quantityPerPiece*component.unitCost));if(laborCost>0)snapshot.run(randomUUID(),companyId,salesLineId,costing.recipeId,"labor",null,"Mão de obra",1,laborCost,laborCost);const costLines=this.database.prepare("SELECT category,description,cost_per_piece AS costPerPiece FROM product_recipe_cost_lines WHERE company_id=? AND recipe_id=?").all(companyId,costing.recipeId);for(const component of costLines)snapshot.run(randomUUID(),companyId,salesLineId,costing.recipeId,component.category,null,component.description,1,component.costPerPiece,component.costPerPiece);}
      }
      audit(this.database,companyId,userId,"updated",orderId);
      return this.get(companyId,orderId);
    })();
  }

  returnItems(companyId,userId,orderId,{lines,reason="Devolução de cliente"}){
    if(!Array.isArray(lines)||!lines.length)throw invalid("Informe os itens devolvidos.");
    if(typeof reason!=="string"||!reason.trim()||reason.trim().length>120)throw invalid("Informe o motivo da devolução.");
    return this.database.transaction(()=>{
      const order=this.get(companyId,orderId);
      if(!order)throw missing();
      if(!["partially_delivered","delivered"].includes(order.status))throw conflict("Somente pedidos com entrega registrada podem ter devolução.");
      const hasReturnedCol=Boolean(this.database.prepare("PRAGMA table_info('sales_order_lines')").all().some(c=>c.name==="returned_quantity"));
      const hasAdj=Boolean(this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finished_goods_adjustments'").get());
      for(const req of lines){
        const line=order.lines.find(item=>item.id===req?.lineId);
        const alreadyReturned=hasReturnedCol?Number(this.database.prepare("SELECT returned_quantity FROM sales_order_lines WHERE id=? AND company_id=?").get(req?.lineId,companyId)?.returned_quantity??0):0;
        const maxReturn=line?line.deliveredQuantity-alreadyReturned:0;
        if(!line||!Number.isInteger(req.quantity)||req.quantity<1||req.quantity>maxReturn)throw invalid("A quantidade devolvida excede o saldo entregue.");
        this.database.prepare("UPDATE product_variants SET stock_on_hand=stock_on_hand+? WHERE id=? AND company_id=?").run(req.quantity,line.variantId,companyId);
        if(hasReturnedCol)this.database.prepare("UPDATE sales_order_lines SET returned_quantity=returned_quantity+? WHERE id=? AND company_id=?").run(req.quantity,line.id,companyId);
        if(hasAdj)this.database.prepare("INSERT INTO finished_goods_adjustments (id,company_id,variant_id,direction,quantity,reason,reference,user_id) VALUES (?,?,?,?,?,?,?,?)").run(randomUUID(),companyId,line.variantId,"in",req.quantity,reason.trim(),orderId,userId);
      }
      audit(this.database,companyId,userId,"return.recorded",orderId);
      return this.get(companyId,orderId);
    })();
  }

}

function audit(db,companyId,userId,action,id){db.prepare("INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)").run(randomUUID(),companyId,userId,action,"sales_order",id);}
function round(value){return Math.round((Number(value)+Number.EPSILON)*100)/100;}
function twoDecimals(value){return Math.abs(value*100-Math.round(value*100))<1e-7;}
function moneyValue(value){return Number.isFinite(value)&&value>=0&&twoDecimals(value);}
function weighted(oldValue,oldCount,newValue,newCount){const total=oldCount+newCount;return total?round((Number(oldValue)*oldCount+Number(newValue)*newCount)/total):0;}
function optionalText(value,max){if(value==null||value==="")return null;if(typeof value!=="string"||value.trim().length>max)return false;return value.trim()||null;}
function pageOptions(options){const requested=options.pageSize??options.limit;const limit=Number.isInteger(Number(requested))?Math.max(1,Math.min(100,Number(requested))):100;const page=Number.isInteger(Number(options.page))?Math.max(1,Number(options.page)):1;return{limit,offset:(page-1)*limit};}
function addMonths(dateValue,months){if(!dateValue)return null;const date=new Date(`${dateValue}T12:00:00`);const day=date.getDate();date.setDate(1);date.setMonth(date.getMonth()+months);const last=new Date(date.getFullYear(),date.getMonth()+1,0).getDate();date.setDate(Math.min(day,last));return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;}
function validDate(value){if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(`${value}T00:00:00.000Z`);return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;}
function optionalDate(value){return value===null||value===""||validDate(value);}
function invalid(message){const error=new Error(message);error.status=400;return error;}
function conflict(message){const error=new Error(message);error.status=409;return error;}
function missing(){const error=new Error("Pedido não encontrado.");error.status=404;return error;}
