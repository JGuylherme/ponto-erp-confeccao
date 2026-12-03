import { randomUUID } from "node:crypto";

export class ProductSpecificationService {
  constructor(database) {
    this.database = database;
  }

  variants(companyId, productId) {
    return this.database
      .prepare(
        `
      SELECT id,product_id AS productId,sku,color,size,stock_on_hand AS stockOnHand,
        reserved_quantity AS reservedQuantity,active,created_at AS createdAt
      FROM product_variants WHERE company_id=? AND product_id=? ORDER BY color COLLATE NOCASE,size COLLATE NOCASE
    `,
      )
      .all(companyId, productId);
  }

  stockSummary(companyId) {
    const rows = this.database
      .prepare(
        `
      SELECT product_id AS productId,
        COALESCE(SUM(stock_on_hand), 0) AS stockOnHand,
        COALESCE(SUM(reserved_quantity), 0) AS reservedQuantity,
        COUNT(*) AS variantCount
      FROM product_variants
      WHERE company_id = ? AND active = 1
      GROUP BY product_id
    `,
      )
      .all(companyId);
    return Object.fromEntries(rows.map((row) => [row.productId, row]));
  }

  addVariant(companyId, userId, productId, input) {
    const sku = text(input?.sku);
    const color = text(input?.color);
    const size = text(input?.size);
    if (
      !sku ||
      sku.length > 64 ||
      !color ||
      color.length > 60 ||
      !size ||
      size.length > 30
    )
      throw validationError(
        "Informe código SKU, cor e tamanho dentro dos limites.",
      );
    const product = this.database
      .prepare(
        "SELECT 1 FROM records WHERE id=? AND company_id=? AND collection='products'",
      )
      .get(productId, companyId);
    if (!product) throw notFound("Produto não encontrado nesta empresa.");
    const id = randomUUID();
    try {
      this.database.transaction(() => {
        this.database
          .prepare(
            "INSERT INTO product_variants (id,company_id,product_id,sku,color,size,created_by) VALUES (?,?,?,?,?,?,?)",
          )
          .run(id, companyId, productId, sku, color, size, userId);
        this.#audit(companyId, userId, "variant.created", id);
      })();
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        throw conflict(
          "Já existe uma variação com este SKU ou combinação de cor e tamanho.",
        );
      throw error;
    }
    return this.variants(companyId, productId).find(
      (variant) => variant.id === id,
    );
  }

  updateVariant(companyId, userId, productId, variantId, input) {
    const sku = text(input?.sku);
    const color = text(input?.color);
    const size = text(input?.size);
    const active = input?.active === false ? 0 : 1;
    if (!sku || sku.length > 64 || !color || color.length > 60 || !size || size.length > 30)
      throw validationError("Informe código SKU, cor e tamanho dentro dos limites.");
    try {
      const updated = this.database.transaction(() => {
        const res = this.database
          .prepare(
            "UPDATE product_variants SET sku=?, color=?, size=?, active=? WHERE id=? AND company_id=? AND product_id=?",
          )
          .run(sku, color, size, active, variantId, companyId, productId);
        if (res.changes) this.#audit(companyId, userId, "variant.updated", variantId);
        return res.changes;
      })();
      if (!updated) throw notFound("Variação não encontrada.");
    } catch (error) {
      if (error.code === "SQLITE_CONSTRAINT_UNIQUE")
        throw conflict("Já existe uma variação com este SKU ou combinação de cor e tamanho.");
      throw error;
    }
    return this.variants(companyId, productId).find((v) => v.id === variantId);
  }

  adjustStock(companyId, userId, productId, variantId, { direction, quantity, reason, reference = "" }) {
    if (!["in", "out"].includes(direction))
      throw validationError("Selecione entrada ou saída.");
    if (!Number.isInteger(quantity) || quantity < 1)
      throw validationError("Informe uma quantidade inteira maior que zero.");
    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 120)
      throw validationError("Informe o motivo do ajuste.");
    if (typeof reference !== "string" || reference.length > 120)
      throw validationError("A referência deve ter até 120 caracteres.");
    return this.database.transaction(() => {
      const variant = this.database
        .prepare("SELECT id, stock_on_hand AS stockOnHand, reserved_quantity AS reservedQuantity FROM product_variants WHERE id=? AND company_id=? AND product_id=?")
        .get(variantId, companyId, productId);
      if (!variant) throw notFound("Variação não encontrada.");
      if (direction === "out" && quantity > Number(variant.stockOnHand) - Number(variant.reservedQuantity))
        throw validationError("A saída excede o saldo disponível sem reserva.");
      const delta = direction === "in" ? quantity : -quantity;
      this.database
        .prepare("UPDATE product_variants SET stock_on_hand = stock_on_hand + ? WHERE id=? AND company_id=?")
        .run(delta, variantId, companyId);
      const hasAdj = Boolean(this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finished_goods_adjustments'").get());
      if (hasAdj) {
        this.database
          .prepare("INSERT INTO finished_goods_adjustments (id,company_id,variant_id,direction,quantity,reason,reference,user_id) VALUES (?,?,?,?,?,?,?,?)")
          .run(randomUUID(), companyId, variantId, direction, quantity, reason.trim(), reference.trim() || null, userId);
      }
      this.#audit(companyId, userId, `variant.stock.${direction}`, variantId);
      return this.variants(companyId, productId).find((v) => v.id === variantId);
    })();
  }

  variantMovements(companyId, productId, variantId) {
    const variant = this.database
      .prepare("SELECT id FROM product_variants WHERE id=? AND company_id=? AND product_id=?")
      .get(variantId, companyId, productId);
    if (!variant) return null;
    const hasAdj = Boolean(this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finished_goods_adjustments'").get());
    const prodRows = this.database
      .prepare("SELECT f.id, 'in' AS direction, f.quantity, 'Produção · ' || f.production_order_id AS reason, f.production_order_id AS reference, f.created_at AS createdAt, u.name AS userName FROM finished_goods_movements f LEFT JOIN users u ON u.id=f.user_id AND u.company_id=f.company_id WHERE f.company_id=? AND f.variant_id=?")
      .all(companyId, variantId);
    const salesRows = this.database
      .prepare("SELECT s.id, 'out' AS direction, s.quantity, 'Expedição · ' || s.sales_order_id AS reason, s.sales_order_id AS reference, s.created_at AS createdAt, u.name AS userName FROM sales_stock_movements s LEFT JOIN users u ON u.id=s.user_id AND u.company_id=s.company_id WHERE s.company_id=? AND s.variant_id=?")
      .all(companyId, variantId);
    const adjRows = hasAdj
      ? this.database
          .prepare("SELECT a.id, a.direction, a.quantity, a.reason, a.reference, a.created_at AS createdAt, u.name AS userName FROM finished_goods_adjustments a LEFT JOIN users u ON u.id=a.user_id AND u.company_id=a.company_id WHERE a.company_id=? AND a.variant_id=?")
          .all(companyId, variantId)
      : [];
    return [...prodRows, ...salesRows, ...adjRows]
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 100);
  }

  recipes(companyId, productId) {
    const hasCostLines=Boolean(this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_recipe_cost_lines'").get());
    const versions = this.database
      .prepare(
        `
      SELECT id,product_id AS productId,version,status,estimated_minutes AS estimatedMinutes,
        labor_cost_per_piece AS laborCostPerPiece,
        instructions,created_at AS createdAt
      FROM product_recipes WHERE company_id=? AND product_id=? ORDER BY version DESC
    `,
      )
      .all(companyId, productId);
    return versions.map((recipe) => {
      const lines=this.database
        .prepare(
          `
          SELECT l.material_id AS materialId,json_extract(m.payload,'$.name') AS material,
          json_extract(m.payload,'$.unit') AS unit,l.quantity_per_piece AS quantityPerPiece,
          COALESCE(CAST(json_extract(m.payload,'$.unitCost') AS REAL),0) AS unitCost
        FROM product_recipe_lines l
        JOIN records m ON m.id=l.material_id AND m.company_id=l.company_id AND m.collection='materials'
        WHERE l.company_id=? AND l.recipe_id=? ORDER BY m.payload COLLATE NOCASE
      `,
        )
        .all(companyId, recipe.id);
      const costLines=hasCostLines?this.database.prepare("SELECT id,category,description,cost_per_piece AS costPerPiece FROM product_recipe_cost_lines WHERE company_id=? AND recipe_id=? ORDER BY category,description").all(companyId,recipe.id):[];
      const estimatedMaterialCost=roundCurrency(lines.reduce((sum,line)=>sum+Number(line.quantityPerPiece)*Number(line.unitCost),0));const estimatedOtherCost=roundCurrency(costLines.reduce((sum,line)=>sum+Number(line.costPerPiece),0));
      return {...recipe,lines,costLines,estimatedMaterialCost,estimatedOtherCost,estimatedTotalCost:roundCurrency(estimatedMaterialCost+Number(recipe.laborCostPerPiece)+estimatedOtherCost)};
    });
  }

  saveRecipe(companyId, userId, productId, input) {
    const lines = input?.lines;
    const costLines=input?.costLines??[];
    const estimatedMinutes =
      input?.estimatedMinutes === "" || input?.estimatedMinutes == null
        ? null
        : Number(input.estimatedMinutes);
    const instructions = text(input?.instructions);
    const laborCostPerPiece = Number(input?.laborCostPerPiece ?? 0);
    if (!Array.isArray(lines) || lines.length === 0 || lines.length > 100)
      throw validationError("A ficha técnica precisa ter ao menos um insumo.");
    if(!Array.isArray(costLines)||costLines.length>50||costLines.some(line=>!(["packaging","energy","overhead","tax_fee","other"].includes(line?.category)||!text(line?.description)||text(line.description).length>120||!Number.isFinite(line?.costPerPiece)||line.costPerPiece<0||!twoDecimals(line.costPerPiece))))throw validationError("Confira categorias, descrições e valores dos custos adicionais.");
    if (new Set(lines.map((line) => line?.materialId)).size !== lines.length)
      throw validationError(
        "Cada insumo deve aparecer apenas uma vez na ficha técnica.",
      );
    if (
      estimatedMinutes !== null &&
      (!Number.isInteger(estimatedMinutes) ||
        estimatedMinutes < 1 ||
        estimatedMinutes > 100000)
    )
      throw validationError(
        "O tempo estimado deve ser um número inteiro positivo de minutos.",
      );
    if (!Number.isFinite(laborCostPerPiece) || laborCostPerPiece < 0 || laborCostPerPiece > 1000000 || !twoDecimals(laborCostPerPiece))
      throw validationError("Informe um custo de mão de obra válido, com até duas casas decimais.");
    if (instructions.length > 4000)
      throw validationError("As instruções devem ter até 4.000 caracteres.");

    const id = randomUUID();
    this.database.transaction(() => {
      const product = this.database
        .prepare(
          "SELECT 1 FROM records WHERE id=? AND company_id=? AND collection='products'",
        )
        .get(productId, companyId);
      if (!product) throw notFound("Produto não encontrado nesta empresa.");
      for (const line of lines) {
        if (
          !line ||
          typeof line.materialId !== "string" ||
          !Number.isFinite(line.quantityPerPiece) ||
          line.quantityPerPiece <= 0
        )
          throw validationError("Confira os insumos e o consumo por peça.");
        const material = this.database
          .prepare(
            "SELECT 1 FROM records WHERE id=? AND company_id=? AND collection='materials'",
          )
          .get(line.materialId, companyId);
        if (!material)
          throw validationError("Um dos insumos não pertence a esta empresa.");
      }
      const version = this.database
        .prepare(
          "SELECT COALESCE(MAX(version),0)+1 AS next FROM product_recipes WHERE company_id=? AND product_id=?",
        )
        .get(companyId, productId).next;
      this.database
        .prepare(
          "UPDATE product_recipes SET status='archived' WHERE company_id=? AND product_id=? AND status='active'",
        )
        .run(companyId, productId);
      this.database
        .prepare(
          "INSERT INTO product_recipes (id,company_id,product_id,version,status,estimated_minutes,instructions,created_by,labor_cost_per_piece) VALUES (?,?,?,?,'active',?,?,?,?)",
        )
        .run(
          id,
          companyId,
          productId,
          version,
          estimatedMinutes,
          instructions || null,
          userId,
          laborCostPerPiece,
        );
      const insertLine = this.database.prepare(
        "INSERT INTO product_recipe_lines (id,company_id,recipe_id,material_id,quantity_per_piece) VALUES (?,?,?,?,?)",
      );
      for (const line of lines)
        insertLine.run(
          randomUUID(),
          companyId,
          id,
          line.materialId,
          line.quantityPerPiece,
        );
      const hasCostLines=this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_recipe_cost_lines'").get();
      if(costLines.length&&!hasCostLines)throw validationError("Atualize o banco de dados para cadastrar custos adicionais.");
      if(hasCostLines){const addCost=this.database.prepare("INSERT INTO product_recipe_cost_lines (id,company_id,recipe_id,category,description,cost_per_piece) VALUES (?,?,?,?,?,?)");for(const line of costLines)addCost.run(randomUUID(),companyId,id,line.category,text(line.description),line.costPerPiece);}
      this.#audit(companyId, userId, "recipe.created", id);
    })();
    return this.recipes(companyId, productId)[0];
  }

  hasVariants(companyId, productId) {
    return Boolean(
      this.database
        .prepare(
          "SELECT 1 FROM product_variants WHERE company_id=? AND product_id=? LIMIT 1",
        )
        .get(companyId, productId),
    );
  }

  #audit(companyId, userId, action, id) {
    this.database
      .prepare(
        "INSERT INTO audit_logs (id,company_id,user_id,action,entity,entity_id) VALUES (?,?,?,?,?,?)",
      )
      .run(randomUUID(), companyId, userId, action, "product", id);
  }
}

const text = (value) => (typeof value === "string" ? value.trim() : "");
const roundCurrency=(value)=>Math.round((Number(value)+Number.EPSILON)*100)/100;
const twoDecimals=(value)=>Math.abs(value*100-Math.round(value*100))<1e-7;
function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}
function notFound(message) {
  const error = new Error(message);
  error.status = 404;
  return error;
}
function conflict(message) {
  const error = new Error(message);
  error.status = 409;
  return error;
}
