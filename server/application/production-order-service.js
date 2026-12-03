import { randomUUID } from "node:crypto";

export const PRODUCTION_FLOW = [
  "planning",
  "separation",
  "cutting",
  "sewing",
  "finishing",
  "quality",
  "completed",
];

export class ProductionOrderService {
  constructor(database, inventory) {
    this.database = database;
    this.inventory = inventory;
  }

  list(companyId, options = {}) {
    this.#ensureWorkflow(companyId);
    const {limit,offset}=pageOptions(options);const sortExpression={dueDate:"p.due_date",product:"pr.payload",stage:"sd.position",status:"p.status",id:"p.id"}[options.sort]??"p.due_date";const sortDirection=String(options.direction).toLowerCase()==="asc"?"ASC":"DESC";
    const items=this.database
      .prepare(
        `
      SELECT p.id,p.product_id AS productId,json_extract(pr.payload,'$.name') AS product,
        p.recipe_id AS recipeId,p.status,p.planned_quantity AS plannedQuantity,
        p.produced_quantity AS producedQuantity,p.rejected_quantity AS rejectedQuantity,
        p.priority,p.due_date AS dueDate,p.assigned,p.assigned_employee_id AS assignedEmployeeId,e.name AS employee,
        p.current_stage_key AS stageKey,COALESCE(sd.label, p.current_stage_key) AS stage,sd.stage_type AS stageType,sd.position AS stagePosition,(SELECT COUNT(*) FROM production_stage_definitions activeStages WHERE activeStages.company_id=p.company_id AND activeStages.enabled=1) AS stageCount,
        p.notes,p.actual_material_cost AS actualMaterialCost,p.actual_facade_cost AS actualFacadeCost,
        p.actual_labor_cost AS actualLaborCost,p.actual_other_cost AS actualOtherCost,p.actual_output_cost AS actualOutputCost,
        p.material_cost_allocated AS materialCostAllocated,p.labor_cost_allocated AS laborCostAllocated,p.other_cost_allocated AS otherCostAllocated,p.facade_cost_allocated AS facadeCostAllocated,p.created_at AS createdAt,
        COUNT(l.id) AS variantCount
      FROM production_orders p
      JOIN records pr ON pr.id=p.product_id AND pr.company_id=p.company_id AND pr.collection='products'
      LEFT JOIN production_order_lines l ON l.production_order_id=p.id AND l.company_id=p.company_id
      LEFT JOIN production_stage_definitions sd ON sd.company_id=p.company_id AND sd.stage_key=p.current_stage_key
      LEFT JOIN employees e ON e.id=p.assigned_employee_id AND e.company_id=p.company_id
      WHERE p.company_id=? GROUP BY p.id ORDER BY
        CASE p.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 1 END,
        ${sortExpression} ${sortDirection},p.created_at DESC LIMIT ? OFFSET ?
    `,
      )
      .all(companyId,limit,offset);
    const total=this.database.prepare("SELECT COUNT(*) AS total FROM production_orders WHERE company_id=?").get(companyId).total;
    return {items,page:Math.floor(offset/limit)+1,pageSize:limit,total};
  }

  get(companyId, orderId) {
    this.#ensureWorkflow(companyId);
    const order = this.database
      .prepare(
        `
      SELECT p.id,p.product_id AS productId,json_extract(pr.payload,'$.name') AS product,
        p.recipe_id AS recipeId,p.status,p.planned_quantity AS plannedQuantity,
        p.produced_quantity AS producedQuantity,p.rejected_quantity AS rejectedQuantity,
        p.priority,p.due_date AS dueDate,p.assigned,p.assigned_employee_id AS assignedEmployeeId,e.name AS employee,
        p.current_stage_key AS stageKey,COALESCE(sd.label,p.current_stage_key) AS stage,
        p.notes,p.actual_material_cost AS actualMaterialCost,p.actual_facade_cost AS actualFacadeCost,
        p.actual_labor_cost AS actualLaborCost,p.actual_other_cost AS actualOtherCost,p.actual_output_cost AS actualOutputCost,
        p.material_cost_allocated AS materialCostAllocated,p.labor_cost_allocated AS laborCostAllocated,p.other_cost_allocated AS otherCostAllocated,p.facade_cost_allocated AS facadeCostAllocated,p.created_at AS createdAt,
        p.sales_order_id AS salesOrderId
      FROM production_orders p
      JOIN records pr ON pr.id=p.product_id AND pr.company_id=p.company_id AND pr.collection='products'
      LEFT JOIN production_stage_definitions sd ON sd.company_id=p.company_id AND sd.stage_key=p.current_stage_key
      LEFT JOIN employees e ON e.id=p.assigned_employee_id AND e.company_id=p.company_id
      WHERE p.company_id=? AND p.id=?
    `,
      )
      .get(companyId, orderId);
    if (!order) return null;
    order.stageType=this.database.prepare("SELECT stage_type AS stageType,position FROM production_stage_definitions WHERE company_id=? AND stage_key=?").get(companyId,order.stageKey)?.stageType??order.status;
    order.lines = this.database
      .prepare(
        `
      SELECT l.id,l.variant_id AS variantId,v.sku,v.color,v.size,l.planned_quantity AS plannedQuantity,
        l.produced_quantity AS producedQuantity,l.rejected_quantity AS rejectedQuantity
      FROM production_order_lines l JOIN product_variants v ON v.id=l.variant_id AND v.company_id=l.company_id
      WHERE l.company_id=? AND l.production_order_id=? ORDER BY v.color,v.size
    `,
      )
      .all(companyId, orderId);
    order.materials = this.database
      .prepare(
        `
      SELECT r.material_id AS materialId,json_extract(m.payload,'$.name') AS material,
        json_extract(m.payload,'$.unit') AS unit,r.required_quantity AS requiredQuantity,
        r.consumed_quantity AS consumedQuantity,COALESCE(a.actual_quantity,0) AS actualQuantity,
        COALESCE(a.wasted_quantity,0) AS wastedQuantity,COALESCE(a.cost,0) AS actualCost,
        COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0) AS unitCost
      FROM production_material_reservations r JOIN records m ON m.id=r.material_id AND m.company_id=r.company_id AND m.collection='materials'
      LEFT JOIN (SELECT material_id,company_id,production_order_id,SUM(actual_quantity) AS actual_quantity,SUM(wasted_quantity) AS wasted_quantity,SUM(actual_quantity*unit_cost) AS cost FROM production_material_consumptions GROUP BY material_id,company_id,production_order_id) a ON a.material_id=r.material_id AND a.company_id=r.company_id AND a.production_order_id=r.production_order_id
      WHERE r.company_id=? AND r.production_order_id=?
    `,
      )
      .all(companyId, orderId);
    if (order.materials.length === 0) {
      order.materials = this.database
        .prepare(
          `
        SELECT l.material_id AS materialId,json_extract(m.payload,'$.name') AS material,
          json_extract(m.payload,'$.unit') AS unit,l.quantity_per_piece*? AS requiredQuantity,
          0 AS consumedQuantity,0 AS actualQuantity,0 AS wastedQuantity,0 AS actualCost,
          COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0) AS unitCost
        FROM product_recipe_lines l JOIN records m ON m.id=l.material_id AND m.company_id=l.company_id AND m.collection='materials'
        WHERE l.company_id=? AND l.recipe_id=?
      `,
        )
        .all(order.plannedQuantity, companyId, order.recipeId);
    }
    order.materialsReserved = [
      "separation",
      "cutting",
      "sewing",
      "finishing",
      "quality",
    ].includes(order.status);
    return order;
  }

  create(companyId, userId, input) {
    this.#ensureWorkflow(companyId);
    const {
      productId,
      lines,
      dueDate = null,
      priority = "Normal",
      assigned,
      assignedEmployeeId=input?.assignedEmployeeId||null,
      notes = "",
    } = input ?? {};
    if (
      typeof productId !== "string" ||
      !Array.isArray(lines) ||
      !lines.length ||
      lines.length > 200
    )
      throw validationError("Selecione um produto e ao menos uma variação.");
    if (new Set(lines.map((line) => line?.variantId)).size !== lines.length)
      throw validationError(
        "Cada variação pode ser adicionada uma vez por ordem.",
      );
    if (!optionalDate(dueDate) || !["Normal", "Alta"].includes(priority))
      throw validationError("Confira a previsão de entrega e a prioridade.");
    if (assigned!=null&&(typeof assigned!=="string"||assigned.trim().length>120))
      throw validationError("Informe a equipe ou facção responsável.");
    if (typeof notes !== "string" || notes.length > 2000)
      throw validationError("As observações devem ter até 2.000 caracteres.");

    const id = `OP-${randomUUID().slice(0, 8).toUpperCase()}`;
    this.database.transaction(() => {
      const recipe = this.database
        .prepare(
          "SELECT id FROM product_recipes WHERE company_id=? AND product_id=? AND status='active'",
        )
        .get(companyId, productId);
      if (!recipe)
        throw conflict(
          "Cadastre uma ficha técnica ativa antes de abrir a ordem.",
        );
      const firstStage=this.database.prepare("SELECT stage_key AS stageKey,stage_type AS stageType FROM production_stage_definitions WHERE company_id=? AND enabled=1 ORDER BY position LIMIT 1").get(companyId);
      if(!firstStage||firstStage.stageType!=="planning")throw conflict("Configure um fluxo de produção iniciado pelo planejamento.");
      let employee=null;
      if(assignedEmployeeId){employee=this.database.prepare("SELECT id,name FROM employees WHERE id=? AND company_id=? AND active=1").get(assignedEmployeeId,companyId);if(!employee)throw validationError("Selecione um funcionário ativo desta empresa.");}
      const assignedName=assigned?.trim()||employee?.name;
      if(!assignedName)throw validationError("Informe um responsável ou selecione um funcionário.");
      let plannedQuantity = 0;
      const variants = [];
      for (const line of lines) {
        if (
          !line ||
          typeof line.variantId !== "string" ||
          !Number.isInteger(line.quantity) ||
          line.quantity < 1
        )
          throw validationError(
            "Informe uma quantidade inteira para cada variação.",
          );
        const variant = this.database
          .prepare(
            "SELECT id FROM product_variants WHERE id=? AND company_id=? AND product_id=? AND active=1",
          )
          .get(line.variantId, companyId, productId);
        if (!variant)
          throw validationError(
            "Uma das variações não pertence a este produto.",
          );
        variants.push({ ...line, variantId: variant.id });
        plannedQuantity += line.quantity;
      }
      this.database
        .prepare(
          `
        INSERT INTO production_orders (id,company_id,product_id,recipe_id,planned_quantity,priority,due_date,assigned,notes,created_by,assigned_employee_id,current_stage_key)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
      `,
        )
        .run(
          id,
          companyId,
          productId,
          recipe.id,
          plannedQuantity,
          priority,
          dueDate,
          assignedName,
          notes.trim() || null,
          userId,
          assignedEmployeeId,
          firstStage.stageKey,
        );
      const plannedMaterialCost=Number(this.database.prepare(`SELECT COALESCE(SUM(rl.quantity_per_piece*CAST(json_extract(m.payload,'$.unitCost') AS REAL)),0) AS amount FROM product_recipe_lines rl JOIN records m ON m.id=rl.material_id AND m.company_id=rl.company_id WHERE rl.company_id=? AND rl.recipe_id=?`).get(companyId,recipe.id).amount)*plannedQuantity;
      const plannedLaborCost=Number(this.database.prepare("SELECT COALESCE(labor_cost_per_piece,0) AS amount FROM product_recipes WHERE id=? AND company_id=?").get(recipe.id,companyId).amount)*plannedQuantity;
      const plannedOtherCost=Number(this.database.prepare("SELECT COALESCE(SUM(cost_per_piece),0) AS amount FROM product_recipe_cost_lines WHERE recipe_id=? AND company_id=?").get(recipe.id,companyId).amount)*plannedQuantity;
      this.database.prepare("UPDATE production_orders SET planned_material_cost=?,planned_labor_cost=?,planned_other_cost=?,planned_cost_snapshot_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?")
        .run(roundCurrency(plannedMaterialCost),roundCurrency(plannedLaborCost),roundCurrency(plannedOtherCost),id,companyId);
      const addLine = this.database.prepare(
        "INSERT INTO production_order_lines (id,company_id,production_order_id,variant_id,planned_quantity) VALUES (?,?,?,?,?)",
      );
      for (const line of variants)
        addLine.run(randomUUID(), companyId, id, line.variantId, line.quantity);
      this.#event(
        companyId,
        userId,
        id,
        null,
        firstStage.stageKey,
        0,
        0,
        0,
        "Ordem criada.",
        {stageKey:firstStage.stageKey,startsStage:true,employeeId:assignedEmployeeId},
      );
      this.#audit(companyId, userId, "created", id);
    })();
    return this.get(companyId, id);
  }

  advance(companyId, userId, orderId, nextStageKey) {
    this.#ensureWorkflow(companyId);
    return this.database.transaction(() => {
      const order = this.get(companyId, orderId);
      if (!order) throw notFound();
      const stages=this.database.prepare("SELECT stage_key AS stageKey,stage_type AS stageType,label,position FROM production_stage_definitions WHERE company_id=? AND enabled=1 ORDER BY position").all(companyId);
      const index=stages.findIndex(stage=>stage.stageKey===order.stageKey);
      const next=stages[index+1];
      if(index<0||!next||(nextStageKey&&next.stageKey!==nextStageKey))throw conflict("A ordem deve avançar uma etapa por vez conforme o fluxo configurado.");
      const current=stages[index];
      if (["sewing", "finishing"].includes(current.stageType)) {
        const openFacade = this.database
          .prepare(
            "SELECT 1 FROM facade_batches WHERE company_id=? AND production_order_id=? AND stage=? AND status!='returned' LIMIT 1",
          )
          .get(companyId, orderId, current.stageType);
        if (openFacade)
          throw conflict(
            "Registre o retorno completo da facção antes de avançar esta etapa.",
          );
      }
      if (current.stageType === "planning")
        this.#reserveMaterials(companyId, userId, order);
      this.database.prepare("UPDATE production_events SET completed_at=CURRENT_TIMESTAMP WHERE company_id=? AND production_order_id=? AND stage_key=? AND completed_at IS NULL").run(companyId,orderId,current.stageKey);
      const nextStatus=legacyStatus(next.stageType,current.stageType);
      this.database
        .prepare(
          "UPDATE production_orders SET status=?,current_stage_key=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?",
        )
        .run(nextStatus,next.stageKey,orderId, companyId);
      this.#event(
        companyId,
        userId,
        orderId,
        order.stageKey,
        next.stageKey,
        0,
        0,
        0,
        null,
        {stageKey:next.stageKey,startsStage:true,employeeId:order.assignedEmployeeId},
      );
      this.#audit(companyId, userId, `stage.${next.stageKey}`, orderId);
      return this.get(companyId, orderId);
    })();
  }

  complete(companyId, userId, orderId, input) {
    const outputLines = input?.lines;
    if (!Array.isArray(outputLines) || !outputLines.length)
      throw validationError(
        "Informe a produção aprovada e rejeitada por variação.",
      );
    return this.database.transaction(() => {
      const order = this.get(companyId, orderId);
      if (!order) throw notFound();
      if (order.stageType !== "quality")
        throw conflict(
          "A ordem precisa estar na etapa de qualidade para ser concluída.",
        );
      if (
        new Set(outputLines.map((line) => line?.variantId)).size !==
        outputLines.length
      )
        throw validationError("Cada variação deve aparecer apenas uma vez.");
      let processed = 0;
      let approved = 0;
      let rejected = 0;
      const results = [];
      for (const output of outputLines) {
        const line = order.lines.find(
          (item) => item.variantId === output?.variantId,
        );
        if (
          !line ||
          !validCount(output.approvedQuantity) ||
          !validCount(output.rejectedQuantity)
        )
          throw validationError(
            "Confira as quantidades aprovadas e rejeitadas.",
          );
        if (
          output.approvedQuantity + output.rejectedQuantity >
          line.plannedQuantity-line.producedQuantity-line.rejectedQuantity
        )
          throw validationError(
            `A produção de ${line.sku} excede a quantidade planejada.`,
          );
        processed += output.approvedQuantity + output.rejectedQuantity;
        approved += output.approvedQuantity;
        rejected += output.rejectedQuantity;
        results.push({ line, ...output });
      }
      if (processed < 1)
        throw validationError("Registre ao menos uma peça processada.");

      let materialCost=0;
      const recipeLines = this.database
        .prepare(
          "SELECT material_id AS materialId,quantity_per_piece AS quantityPerPiece FROM product_recipe_lines WHERE company_id=? AND recipe_id=?",
        )
        .all(companyId, order.recipeId);
      const actualLines=Array.isArray(input?.materials)?input.materials:null;
      if(actualLines&&new Set(actualLines.map(line=>line?.materialId)).size!==actualLines.length)throw validationError("Cada matéria-prima pode ser informada uma vez por apontamento.");
      if(actualLines?.some(line=>!order.materials.some(material=>material.materialId===line?.materialId)||!Number.isFinite(line.actualQuantity)||line.actualQuantity<0||!Number.isFinite(line.wastedQuantity??0)||(line.wastedQuantity??0)<0||(line.wastedQuantity??0)>line.actualQuantity))throw validationError("Confira o consumo real e as perdas de cada matéria-prima.");
      const consumption=recipeLines.map((line)=>{
        const explicit=actualLines?.find(item=>item.materialId===line.materialId);
        return{materialId:line.materialId,planned:line.quantityPerPiece*processed,actual:explicit?Number(explicit.actualQuantity):line.quantityPerPiece*processed,wasted:explicit?Number(explicit.wastedQuantity??0):0};
      });
      for (const {materialId,planned,actual,wasted} of consumption) {
        const materialPayload=this.database.prepare("SELECT payload FROM records WHERE id=? AND company_id=? AND collection='materials'").get(materialId,companyId)?.payload;
        const unitCost=Number(JSON.parse(materialPayload??"{}").unitCost||0);
        materialCost+=actual*unitCost;
        if(actual>0)this.inventory.consumeReservation(companyId,userId,orderId,materialId,actual);
        this.database.prepare("INSERT INTO production_material_consumptions (id,company_id,production_order_id,material_id,planned_quantity,actual_quantity,wasted_quantity,unit_cost,created_by) VALUES (?,?,?,?,?,?,?,?,?)")
          .run(randomUUID(),companyId,orderId,materialId,planned,actual,wasted,unitCost,userId);
      }
      const laborCost=Number(input?.laborCost??0),otherCost=Number(input?.otherCost??0);
      if(!moneyAmount(laborCost)||!moneyAmount(otherCost))throw validationError("Informe valores válidos para mão de obra e outros custos do apontamento.");

      const updateLine = this.database.prepare(
        "UPDATE production_order_lines SET produced_quantity=produced_quantity+?,rejected_quantity=rejected_quantity+? WHERE company_id=? AND production_order_id=? AND variant_id=?",
      );
      const addStock = this.database.prepare(
        "UPDATE product_variants SET stock_on_hand=stock_on_hand+? WHERE id=? AND company_id=?",
      );
      const stockMovement = this.database.prepare(
        "INSERT INTO finished_goods_movements (id,company_id,production_order_id,variant_id,quantity,user_id) VALUES (?,?,?,?,?,?)",
      );
      const salesLine = order.salesOrderId
        ? this.database.prepare("SELECT id,quantity,reserved_quantity FROM sales_order_lines WHERE company_id=? AND sales_order_id=? AND variant_id=?")
        : null;
      for (const { line, approvedQuantity, rejectedQuantity } of results) {
        updateLine.run(
          approvedQuantity,
          rejectedQuantity,
          companyId,
          orderId,
          line.variantId,
        );
        if (approvedQuantity > 0) {
          addStock.run(approvedQuantity, line.variantId, companyId);
          stockMovement.run(
            randomUUID(),
            companyId,
            orderId,
            line.variantId,
            approvedQuantity,
            userId,
          );
          if(salesLine){
            const sale=salesLine.get(companyId,order.salesOrderId,line.variantId);
            const allocate=Math.min(approvedQuantity,Math.max(0,sale.quantity-sale.reserved_quantity));
            if(allocate>0){
              const held=this.database.prepare("UPDATE product_variants SET reserved_quantity=reserved_quantity+? WHERE id=? AND company_id=? AND stock_on_hand-reserved_quantity>=?").run(allocate,line.variantId,companyId,allocate);
              if(!held.changes)throw conflict(`Não foi possível reservar as peças produzidas de ${line.sku}.`);
              this.database.prepare("UPDATE sales_order_lines SET reserved_quantity=reserved_quantity+? WHERE id=? AND company_id=?").run(allocate,sale.id,companyId);
            }
          }
        }
      }
      const remaining=this.database.prepare("SELECT COALESCE(SUM(planned_quantity-produced_quantity-rejected_quantity),0) AS quantity FROM production_order_lines WHERE company_id=? AND production_order_id=?").get(companyId,orderId).quantity;
      const nextStatus=remaining===0?"completed":legacyStatus("quality","quality");
      const totalApproved=order.producedQuantity+approved;
      const totalRejected=order.rejectedQuantity+rejected;
      const cumulativeMaterial=order.actualMaterialCost+roundCurrency(materialCost);
      const cumulativeLabor=order.actualLaborCost+laborCost;
      const cumulativeOther=order.actualOtherCost+otherCost;
      const facadeDelta=Math.max(0,order.actualFacadeCost-order.facadeCostAllocated);
      const newActualOutputCost=roundCurrency(cumulativeMaterial+cumulativeLabor+cumulativeOther+order.actualFacadeCost);
      const materialToAllocate=approved>0?Math.max(0,cumulativeMaterial-order.materialCostAllocated):0;
      const laborToAllocate=approved>0?Math.max(0,cumulativeLabor-order.laborCostAllocated):0;
      const otherToAllocate=approved>0?Math.max(0,cumulativeOther-order.otherCostAllocated):0;
      const facadeToAllocate=approved>0?facadeDelta:0;
      const allocationQuantity=approved;
      if(allocationQuantity>0){
        const unitComponents={material:materialToAllocate/allocationQuantity,labor:laborToAllocate/allocationQuantity,facade:facadeToAllocate/allocationQuantity,other:otherToAllocate/allocationQuantity};
        const unitCost=Object.values(unitComponents).reduce((sum,value)=>sum+value,0);
        for(const {line,approvedQuantity} of results){
          if(approvedQuantity<=0)continue;
          const variantCost=this.database.prepare("SELECT stock_on_hand,average_unit_cost,average_material_cost,average_labor_cost,average_facade_cost,average_other_cost FROM product_variants WHERE id=? AND company_id=?").get(line.variantId,companyId);
          const nextQty=Number(variantCost.stock_on_hand);
          const previousQty=Math.max(0,nextQty-approvedQuantity);
          const mix=(oldCost,newCost)=>nextQty>0?roundCurrency((previousQty*Number(oldCost)+approvedQuantity*newCost)/nextQty):roundCurrency(newCost);
          this.database.prepare("UPDATE product_variants SET average_unit_cost=?,average_material_cost=?,average_labor_cost=?,average_facade_cost=?,average_other_cost=? WHERE id=? AND company_id=?")
            .run(mix(variantCost.average_unit_cost,unitCost),mix(variantCost.average_material_cost,unitComponents.material),mix(variantCost.average_labor_cost,unitComponents.labor),mix(variantCost.average_facade_cost,unitComponents.facade),mix(variantCost.average_other_cost,unitComponents.other),line.variantId,companyId);
        }
      }
      this.database
        .prepare(
          `
        UPDATE production_orders SET status=?,produced_quantity=?,rejected_quantity=?,actual_material_cost=?,actual_labor_cost=?,actual_other_cost=?,actual_output_cost=?,material_cost_allocated=CASE WHEN ?>0 THEN ? ELSE material_cost_allocated END,labor_cost_allocated=CASE WHEN ?>0 THEN ? ELSE labor_cost_allocated END,other_cost_allocated=CASE WHEN ?>0 THEN ? ELSE other_cost_allocated END,facade_cost_allocated=CASE WHEN ?>0 THEN actual_facade_cost ELSE facade_cost_allocated END,updated_at=CURRENT_TIMESTAMP
        WHERE id=? AND company_id=?
      `,
        )
        .run(nextStatus,totalApproved,totalRejected,cumulativeMaterial,cumulativeLabor,cumulativeOther,newActualOutputCost,approved,cumulativeMaterial,approved,cumulativeLabor,approved,cumulativeOther,approved,orderId,companyId);
      if(remaining===0)this.database.prepare("UPDATE production_events SET completed_at=CURRENT_TIMESTAMP WHERE company_id=? AND production_order_id=? AND stage_key=? AND completed_at IS NULL").run(companyId,orderId,order.stageKey);
      this.#event(
        companyId,
        userId,
        orderId,
        order.stageKey,
        nextStatus,
        processed,
        approved,
        rejected,
        cleanNotes(input?.notes),
        {stageKey:order.stageKey,completedAt:remaining===0,laborCost,otherCost},
      );
      this.#audit(companyId, userId, nextStatus==="completed"?"completed":"output.recorded", orderId);
      return this.get(companyId, orderId);
    })();
  }

  recordProgress(companyId,userId,orderId,input){
    const processed=Number(input?.processedQuantity),approved=Number(input?.approvedQuantity??0),rejected=Number(input?.rejectedQuantity??0);
    const laborCost=Number(input?.laborCost??0),otherCost=Number(input?.otherCost??0);
    if(!validCount(processed)||processed<1||!validCount(approved)||!validCount(rejected)||approved+rejected>processed||!moneyAmount(laborCost)||!moneyAmount(otherCost))throw validationError("Confira quantidades e custos do apontamento.");
    if(typeof input?.notes!=="string"||input.notes.length>1000)throw validationError("As observações devem ter até 1.000 caracteres.");
    return this.database.transaction(()=>{
      const order=this.get(companyId,orderId);if(!order)throw notFound();
      if(["completed","cancelled"].includes(order.status))throw conflict("Não é possível apontar uma ordem encerrada.");
      const startedAt=input.startedAt??new Date().toISOString();const completedAt=input.completedAt??new Date().toISOString();
      if(!validTimestamp(startedAt)||!validTimestamp(completedAt)||new Date(completedAt)<new Date(startedAt))throw validationError("Informe horários válidos para o apontamento.");
      const employee=input.employeeId?this.database.prepare("SELECT id,name FROM employees WHERE id=? AND company_id=? AND active=1").get(input.employeeId,companyId):null;if(input.employeeId&&!employee)throw validationError("Selecione um funcionário ativo desta empresa.");
      this.#event(companyId,userId,orderId,order.stageKey,order.stageKey,processed,approved,rejected,cleanNotes(input.notes),{stageKey:order.stageKey,laborCost,otherCost,startedAt,completedAt,employeeId:employee?.id});
      if(employee)this.database.prepare("UPDATE production_orders SET assigned_employee_id=?,assigned=? WHERE id=? AND company_id=?").run(employee.id,employee.name,orderId,companyId);
      this.database.prepare("UPDATE production_orders SET actual_labor_cost=actual_labor_cost+?,actual_other_cost=actual_other_cost+?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?").run(laborCost,otherCost,orderId,companyId);
      this.#audit(companyId,userId,"progress.recorded",orderId);
      return this.get(companyId,orderId);
    })();
  }

  cancel(companyId, userId, orderId) {
    return this.database.transaction(() => {
      const order = this.get(companyId, orderId);
      if (!order) throw notFound();
      if (order.salesOrderId)
        throw conflict(
          "Esta OP veio de um pedido de venda. Cancele o pedido para encerrar a produção vinculada.",
        );
      if (!["planning", "separation"].includes(order.stageType))
        throw conflict(
          "Só é possível cancelar uma ordem antes do início do corte.",
        );
      this.database
        .prepare(
          "UPDATE production_orders SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?",
        )
        .run(orderId, companyId);
      this.#event(
        companyId,
        userId,
        orderId,
        order.status,
        "cancelled",
        0,
        0,
        0,
        "Ordem cancelada.",
      );
      this.#audit(companyId, userId, "cancelled", orderId);
      return this.get(companyId, orderId);
    })();
  }

  update(companyId, userId, orderId, input) {
    if (input?.dueDate !== undefined && !optionalDate(input.dueDate))
      throw validationError("Confira a previsão de entrega.");
    const dueDate = input?.dueDate ? input.dueDate : null;
    const priority = input?.priority === "Alta" ? "Alta" : input?.priority === "Normal" ? "Normal" : null;
    const assignedEmployeeId = input?.assignedEmployeeId === undefined ? undefined : (input.assignedEmployeeId || null);
    const assigned = typeof input?.assigned === "string" ? input.assigned.trim() : undefined;
    const notes = input?.notes === undefined ? undefined : cleanNotes(input.notes);
    return this.database.transaction(() => {
      const order = this.get(companyId, orderId);
      if (!order) throw notFound();
      if (["completed", "cancelled"].includes(order.status))
        throw conflict("Não é possível editar uma ordem finalizada ou cancelada.");
      let nextEmployeeId = assignedEmployeeId === undefined ? order.assignedEmployeeId : assignedEmployeeId;
      let nextAssigned = assigned === undefined ? order.assigned : assigned;
      if (assignedEmployeeId !== undefined && nextEmployeeId) {
        const employee = this.database
          .prepare("SELECT id,name FROM employees WHERE id=? AND company_id=? AND active=1")
          .get(nextEmployeeId, companyId);
        if (!employee) throw validationError("Selecione um funcionário ativo desta empresa.");
        nextAssigned = employee.name;
      }
      if (!nextAssigned) throw validationError("Informe um responsável ou selecione um funcionário.");
      if (nextAssigned.length > 120) throw validationError("O responsável deve ter no máximo 120 caracteres.");
      const nextDueDate = input?.dueDate === undefined ? order.dueDate : dueDate;
      const nextPriority = priority ?? order.priority;
      const nextNotes = notes === undefined ? order.notes : notes;
      this.database
        .prepare(
          "UPDATE production_orders SET due_date=?, priority=?, assigned=?, assigned_employee_id=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND company_id=?",
        )
        .run(nextDueDate, nextPriority, nextAssigned, nextEmployeeId ?? null, nextNotes, orderId, companyId);
      this.#audit(companyId, userId, "updated", orderId);
      return this.get(companyId, orderId);
    })();
  }

  events(companyId, orderId) {
    if (!this.get(companyId, orderId)) return null;
    return this.database
      .prepare(
        `
      SELECT e.id,e.from_status AS fromStatus,e.to_status AS toStatus,e.stage_key AS stageKey,e.processed_quantity AS processedQuantity,
        e.approved_quantity AS approvedQuantity,e.rejected_quantity AS rejectedQuantity,e.labor_cost AS laborCost,e.other_cost AS otherCost,e.started_at AS startedAt,e.completed_at AS completedAt,e.notes,e.created_at AS createdAt,
        u.name AS userName,emp.name AS employee
      FROM production_events e LEFT JOIN users u ON u.id=e.user_id AND u.company_id=e.company_id LEFT JOIN employees emp ON emp.id=e.employee_id AND emp.company_id=e.company_id
      WHERE e.company_id=? AND e.production_order_id=? ORDER BY e.created_at,e.rowid
    `,
      )
      .all(companyId, orderId);
  }

  #reserveMaterials(companyId, userId, order) {
    const recipeLines = this.database
      .prepare(
        "SELECT material_id AS materialId,quantity_per_piece AS quantityPerPiece FROM product_recipe_lines WHERE company_id=? AND recipe_id=?",
      )
      .all(companyId, order.recipeId);
    if (!recipeLines.length)
      throw conflict("A ficha técnica não tem materiais cadastrados.");
    for (const line of recipeLines) {
      const required = line.quantityPerPiece * order.plannedQuantity;
      const row = this.database
        .prepare(
          "SELECT payload FROM records WHERE id=? AND company_id=? AND collection='materials'",
        )
        .get(line.materialId, companyId);
      const balance = row ? Number(JSON.parse(row.payload).quantity || 0) : 0;
      const reserved = this.database
        .prepare(
          `
        SELECT COALESCE(SUM(r.required_quantity-r.consumed_quantity),0) AS quantity
        FROM production_material_reservations r JOIN production_orders p ON p.id=r.production_order_id AND p.company_id=r.company_id
        WHERE r.company_id=? AND r.material_id=? AND p.status NOT IN ('completed','cancelled')
      `,
        )
        .get(companyId, line.materialId).quantity;
      if (balance - Number(reserved) < required)
        throw validationError(
          `Estoque insuficiente para ${materialName(row)}: necessário ${required}, disponível ${balance - Number(reserved)}.`,
        );
      this.database
        .prepare(
          "INSERT INTO production_material_reservations (id,company_id,production_order_id,material_id,required_quantity) VALUES (?,?,?,?,?)",
        )
        .run(randomUUID(), companyId, order.id, line.materialId, required);
    }
    this.#audit(companyId, userId, "materials.reserved", order.id);
  }

  #ensureWorkflow(companyId) {
    const exists=this.database.prepare("SELECT 1 FROM production_stage_definitions WHERE company_id=? LIMIT 1").get(companyId);
    if(exists)return;
    const stages=[["planning","Planejamento","planning"],["separation","Separação de materiais","separation"],["cutting","Corte","cutting"],["sewing","Costura","sewing"],["finishing","Acabamento","finishing"],["quality","Revisão de qualidade","quality"]];
    const insert=this.database.prepare("INSERT INTO production_stage_definitions (id,company_id,stage_key,label,stage_type,position,enabled) VALUES (?,?,?,?,?,?,1)");
    this.database.transaction(()=>stages.forEach(([key,label,type],index)=>insert.run(randomUUID(),companyId,key,label,type,index+1)))();
  }

  #event(
    companyId,
    userId,
    orderId,
    fromStatus,
    toStatus,
    processed,
    approved,
    rejected,
    notes,
    options={},
  ) {
    this.database
      .prepare(
        "INSERT INTO production_events (id,company_id,production_order_id,user_id,from_status,to_status,processed_quantity,approved_quantity,rejected_quantity,notes,stage_key,labor_cost,other_cost,started_at,completed_at,employee_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        companyId,
        orderId,
        userId,
        fromStatus,
        toStatus,
        processed,
        approved,
        rejected,
        notes,
        options.stageKey??null,
        options.laborCost??0,
        options.otherCost??0,
        options.startedAt??(options.startsStage?new Date().toISOString():null),
        options.completedAt?new Date().toISOString():null,
        options.employeeId??null,
      );
  }

  #audit(companyId, userId, action, orderId) {
    this.database
      .prepare(
        "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        companyId,
        userId,
        action,
        "production_order",
        orderId,
      );
  }
}

export function stageLabel(status) {
  return (
    {
      planning: "Planejamento",
      separation: "Separação de materiais",
      cutting: "Corte",
      sewing: "Costura",
      finishing: "Acabamento",
      quality: "Revisão de qualidade",
      completed: "Concluída",
      cancelled: "Cancelada",
    }[status] ?? status
  );
}

const validCount = (value) => Number.isInteger(value) && value >= 0;
function pageOptions(options){const requested=options.pageSize??options.limit;const limit=Number.isInteger(Number(requested))?Math.max(1,Math.min(100,Number(requested))):100;const page=Number.isInteger(Number(options.page))?Math.max(1,Number(options.page)):1;return{limit,offset:(page-1)*limit};}
const moneyAmount = (value) => Number.isFinite(value) && value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
const validTimestamp = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const legacyStatus = (stageType, previous) => ["planning","separation","cutting","sewing","finishing","quality"].includes(stageType) ? stageType : (previous === "completed" || previous === "cancelled" ? "planning" : previous);
const roundCurrency = (value) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const cleanNotes = (value) =>
  typeof value === "string" ? value.trim().slice(0, 1000) || null : null;
const optionalDate = (value) => {
  if (value === null || value === "") return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};
function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}
function notFound() {
  const error = new Error("Ordem de produção não encontrada.");
  error.status = 404;
  return error;
}
function conflict(message) {
  const error = new Error(message);
  error.status = 409;
  return error;
}
function materialName(row) {
  return row ? JSON.parse(row.payload).name : "material";
}
