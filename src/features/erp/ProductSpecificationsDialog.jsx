import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { api } from "../../lib/api-client.js";

export function ProductSpecificationsDialog({ product, onClose, onNotify }) {
  const [tab, setTab] = useState("variants");
  const [variants, setVariants] = useState([]);
  const [recipes, setRecipes] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [sku, setSku] = useState(product.code);
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState("");
  const [laborCostPerPiece, setLaborCostPerPiece] = useState("");
  const [instructions, setInstructions] = useState("");
  const [lines, setLines] = useState([
    { materialId: "", quantityPerPiece: "" },
  ]);
  const [costLines,setCostLines]=useState([]);
  const [adjusting, setAdjusting] = useState(null);
  const [adjDirection, setAdjDirection] = useState("in");
  const [adjQty, setAdjQty] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [adjHistory, setAdjHistory] = useState(null);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [variantResponse, recipeResponse, materialResponse] =
        await Promise.all([
          api(`/products/${product.id}/variants`),
          api(`/products/${product.id}/recipes`),
          api("/materials"),
        ]);
      setVariants(variantResponse.items);
      setRecipes(recipeResponse.items);
      setMaterials(materialResponse.items);
      const active = recipeResponse.items.find((r) => r.status === "active");
      if (active) {
        setEstimatedMinutes(active.estimatedMinutes ? String(active.estimatedMinutes) : "");
        setLaborCostPerPiece(active.laborCostPerPiece ? String(active.laborCostPerPiece) : "");
        setInstructions(active.instructions ?? "");
        setLines(active.lines.length ? active.lines.map((l) => ({ materialId: l.materialId, quantityPerPiece: String(l.quantityPerPiece) })) : [{ materialId: "", quantityPerPiece: "" }]);
        setCostLines((active.costLines ?? []).map((c) => ({ category: c.category, description: c.description, costPerPiece: String(c.costPerPiece) })));
      }
    } catch (loadError) {
      setError(loadError.message);
    }
  };
  useEffect(() => {
    load();
  }, [product.id]);

  const addVariant = async (event) => {
    event.preventDefault();
    setError("");
    try {
      await api(`/products/${product.id}/variants`, {
        method: "POST",
        body: JSON.stringify({ sku, color, size }),
      });
      setSku(product.code);
      setColor("");
      setSize("");
      await load();
      onNotify("Variação cadastrada. O saldo será atualizado pela produção.");
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  const saveRecipe = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { item } = await api(`/products/${product.id}/recipes`, {
        method: "POST",
        body: JSON.stringify({
          estimatedMinutes: estimatedMinutes ? Number(estimatedMinutes) : null,
          laborCostPerPiece: laborCostPerPiece ? Number(laborCostPerPiece) : 0,
          instructions,
          lines: lines.map((line) => ({
            materialId: line.materialId,
            quantityPerPiece: Number(line.quantityPerPiece),
          })),
          costLines:costLines.filter(line=>line.description&&line.costPerPiece!=="").map(line=>({...line,costPerPiece:Number(line.costPerPiece)})),
        }),
      });
      setEstimatedMinutes("");
      setLaborCostPerPiece("");
      setInstructions("");
      setLines([{ materialId: "", quantityPerPiece: "" }]);
      setCostLines([]);
      await load();
      onNotify(`Ficha técnica versão ${item.version} salva.`);
    } catch (saveError) {
      setError(saveError.message);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="dialog product-spec-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-spec-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">PRODUTOS</p>
            <h2 id="product-spec-title">{product.name}</h2>
            <p className="movement-balance">
              Grade de tamanhos e cores, ficha técnica e versões.
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <div className="finance-tabs" role="tablist">
          <button
            role="tab"
            aria-selected={tab === "variants"}
            className={tab === "variants" ? "active" : ""}
            onClick={() => setTab("variants")}
          >
            Variações
          </button>
          <button
            role="tab"
            aria-selected={tab === "recipe"}
            className={tab === "recipe" ? "active" : ""}
            onClick={() => setTab("recipe")}
          >
            Ficha técnica
          </button>
        </div>
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        {tab === "variants" ? (
          <>
            <form className="variant-form" onSubmit={addVariant}>
              <label className="form-field">
                <span>SKU</span>
                <input
                  value={sku}
                  onChange={(event) => setSku(event.target.value)}
                  maxLength={64}
                  required
                />
              </label>
              <label className="form-field">
                <span>Cor</span>
                <input
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                  maxLength={60}
                  required
                />
              </label>
              <label className="form-field">
                <span>Tamanho</span>
                <input
                  value={size}
                  onChange={(event) => setSize(event.target.value)}
                  maxLength={30}
                  required
                />
              </label>
              <button className="button button-primary">
                <Plus size={14} /> Adicionar
              </button>
            </form>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Cor</th>
                    <th>Tamanho</th>
                    <th>Disponível</th>
                    <th>Reservado</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {variants.map((variant) => (
                    <tr key={variant.id}>
                      <td>
                        <span className="id-cell">{variant.sku}</span>
                      </td>
                      <td>{variant.color}</td>
                      <td>{variant.size}</td>
                      <td>{variant.stockOnHand}</td>
                      <td>{variant.reservedQuantity}</td>
                      <td className="row-actions">
                        <button
                          type="button"
                          className="row-edit"
                          onClick={() => {
                            setAdjusting(variant);
                            setAdjDirection("in");
                            setAdjQty("");
                            setAdjReason("");
                            setError("");
                          }}
                        >
                          Ajustar estoque
                        </button>
                        <button
                          type="button"
                          className="row-edit"
                          onClick={async () => {
                            try {
                              const { items } = await api(`/products/${product.id}/variants/${variant.id}/movements`);
                              setAdjHistory({ variant, items });
                            } catch (e) {
                              setError(e.message);
                            }
                          }}
                        >
                          Movimentações
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!variants.length && (
                    <tr>
                      <td colSpan="6" className="empty-state">
                        Nenhuma variação cadastrada.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {adjusting && (
              <form
                className="panel"
                style={{ marginTop: "12px", padding: "12px" }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  setError("");
                  try {
                    await api(`/products/${product.id}/variants/${adjusting.id}/adjust`, {
                      method: "POST",
                      body: JSON.stringify({
                        direction: adjDirection,
                        quantity: Number(adjQty),
                        reason: adjReason,
                      }),
                    });
                    setAdjusting(null);
                    await load();
                    onNotify("Estoque acabado ajustado.");
                  } catch (err) {
                    setError(err.message);
                  }
                }}
              >
                <b>Ajustar estoque · {adjusting.sku} ({adjusting.color} / {adjusting.size})</b>
                <div className="form-grid" style={{ marginTop: "8px" }}>
                  <label className="form-field">
                    <span>Operação</span>
                    <select value={adjDirection} onChange={(e) => setAdjDirection(e.target.value)}>
                      <option value="in">Entrada (inventário / devolução)</option>
                      <option value="out">Saída (perda / amostra / ajuste)</option>
                    </select>
                  </label>
                  <label className="form-field">
                    <span>Quantidade (peças)</span>
                    <input type="number" min="1" step="1" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} required />
                  </label>
                  <label className="form-field customer-wide">
                    <span>Motivo</span>
                    <input value={adjReason} onChange={(e) => setAdjReason(e.target.value)} maxLength={120} placeholder="Ex.: Inventário inicial, amostra comercial" required />
                  </label>
                </div>
                <div className="dialog-actions">
                  <span />
                  <button type="button" className="button button-outline" onClick={() => setAdjusting(null)}>Cancelar</button>
                  <button type="submit" className="button button-primary">Confirmar ajuste</button>
                </div>
              </form>
            )}
            {adjHistory && (
              <div className="panel" style={{ marginTop: "12px", padding: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <b>Histórico · {adjHistory.variant.sku}</b>
                  <button type="button" className="icon-button" onClick={() => setAdjHistory(null)} aria-label="Fechar histórico"><X size={15} /></button>
                </div>
                <div className="movement-history">
                  {adjHistory.items.length ? (
                    <ul>
                      {adjHistory.items.slice(0, 10).map((m) => (
                        <li key={m.id}>
                          <span className={`movement-direction ${m.direction}`}>{m.direction === "in" ? "Entrada" : "Saída"}</span>
                          <b>{m.quantity} un</b>
                          <span>{m.reason}</span>
                          <small>{m.userName ?? "Equipe"} · {String(m.createdAt).slice(0, 16).replace("T", " ")}</small>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty-state">Nenhuma movimentação registrada para esta variação.</p>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <form onSubmit={saveRecipe}>
              <div className="form-grid">
                <label className="form-field">
                  <span>Tempo estimado (minutos)</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={estimatedMinutes}
                    onChange={(event) =>
                      setEstimatedMinutes(event.target.value)
                    }
                  />
                </label>
                <label className="form-field">
                  <span>Mão de obra por peça (R$)</span>
                  <input type="number" min="0" step="0.01" value={laborCostPerPiece} onChange={(event) => setLaborCostPerPiece(event.target.value)} />
                </label>
                <label className="form-field customer-wide">
                  <span>Instruções de fabricação</span>
                  <textarea
                    rows="2"
                    maxLength="4000"
                    value={instructions}
                    onChange={(event) => setInstructions(event.target.value)}
                  />
                </label>
              </div>
              <div className="purchase-lines-heading"><b>Custos adicionais por peça</b><button type="button" className="button button-outline" onClick={()=>setCostLines(current=>[...current,{category:"packaging",description:"",costPerPiece:""}])}><Plus size={14}/> Adicionar custo</button></div>
              {costLines.map((line,index)=><div className="production-line" key={index}><label className="form-field"><span>Categoria</span><select value={line.category} onChange={e=>setCostLines(current=>current.map((item,i)=>i===index?{...item,category:e.target.value}:item))}><option value="packaging">Embalagem</option><option value="energy">Energia</option><option value="overhead">Despesas indiretas / rateio</option><option value="tax_fee">Impostos e taxas</option><option value="other">Outro</option></select></label><label className="form-field"><span>Descrição</span><input value={line.description} maxLength="120" onChange={e=>setCostLines(current=>current.map((item,i)=>i===index?{...item,description:e.target.value}:item))}/></label><label className="form-field"><span>Custo por peça</span><input type="number" min="0" step="0.01" value={line.costPerPiece} onChange={e=>setCostLines(current=>current.map((item,i)=>i===index?{...item,costPerPiece:e.target.value}:item))}/></label><button type="button" className="icon-button" aria-label="Remover custo" onClick={()=>setCostLines(current=>current.filter((_,i)=>i!==index))}><Trash2 size={15}/></button></div>)}
              <div className="purchase-lines-heading">
                <b>Consumo de materiais por peça</b>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() =>
                    setLines((current) => [
                      ...current,
                      { materialId: "", quantityPerPiece: "" },
                    ])
                  }
                >
                  <Plus size={14} /> Adicionar insumo
                </button>
              </div>
              <div className="purchase-lines">
                {lines.map((line, index) => (
                  <div className="purchase-line recipe-line" key={index}>
                    <label className="form-field">
                      <span>Insumo</span>
                      <select
                        required
                        value={line.materialId}
                        onChange={(event) =>
                          setLines((current) =>
                            current.map((item, i) =>
                              i === index
                                ? { ...item, materialId: event.target.value }
                                : item,
                            ),
                          )
                        }
                      >
                        <option value="">Selecione</option>
                        {materials.map((material) => (
                          <option key={material.id} value={material.id}>
                            {material.name} ({material.unit})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="form-field">
                      <span>
                        Quantidade (
                        {materials.find(
                          (material) => material.id === line.materialId,
                        )?.unit ?? "un"}
                        )
                      </span>
                      <input
                        type="number"
                        min="0.001"
                        step="any"
                        required
                        value={line.quantityPerPiece}
                        onChange={(event) =>
                          setLines((current) =>
                            current.map((item, i) =>
                              i === index
                                ? {
                                    ...item,
                                    quantityPerPiece: event.target.value,
                                  }
                                : item,
                            ),
                          )
                        }
                      />
                    </label>
                    {lines.length > 1 && (
                      <button
                        type="button"
                        className="icon-button purchase-remove"
                        aria-label="Remover insumo"
                        onClick={() =>
                          setLines((current) =>
                            current.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="dialog-actions">
                <span />
                {recipes.length > 0 && (
                  <small>
                    Versão atual: {recipes[0].version}. Salvar cria uma nova
                    versão.
                  </small>
                )}
                <button className="button button-primary">
                  Salvar nova versão
                </button>
              </div>
            </form>
            <div className="recipe-history">
              <b>Versões anteriores</b>
              {recipes.map((recipe) => (
                <p key={recipe.id}>
                  v{recipe.version} ·{" "}
                  {recipe.status === "active" ? "Ativa" : "Arquivada"} ·{" "}
                  {recipe.lines.length} insumos
                  {recipe.estimatedMaterialCost>0?` · custo de materiais ${new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(recipe.estimatedMaterialCost)}/peça`:" · custo de materiais pendente"}
                  {` · mão de obra ${new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(recipe.laborCostPerPiece)}/peça`}
                  {` · outros custos ${new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(recipe.estimatedOtherCost||0)}/peça`}
                  {recipe.estimatedMinutes
                    ? ` · ${recipe.estimatedMinutes} min`
                    : ""}
                </p>
              ))}
              {!recipes.length && (
                <p className="cell-muted">
                  Ainda não há ficha técnica para este produto.
                </p>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
