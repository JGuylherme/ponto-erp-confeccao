import { useState } from "react";
import { X } from "lucide-react";

export function ProductionCompletionDialog({ order, onComplete, onClose }) {
  const [lines, setLines] = useState(() =>
    order.lines.map((line) => ({
      variantId: line.variantId,
      approvedQuantity: String(line.plannedQuantity-line.producedQuantity-line.rejectedQuantity),
      rejectedQuantity: "0",
    })),
  );
  const [notes, setNotes] = useState("");
  const [materials,setMaterials]=useState(()=>order.materials.map(material=>({materialId:material.materialId,actualQuantity:"",wastedQuantity:"0"})));
  const [laborCost,setLaborCost]=useState("0");const [otherCost,setOtherCost]=useState("0");
  const submit = (event) => {
    event.preventDefault();
    onComplete({
      lines: lines.map((line) => ({
        variantId: line.variantId,
        approvedQuantity: Number(line.approvedQuantity),
        rejectedQuantity: Number(line.rejectedQuantity),
      })),
      notes,
      materials:materials.map(item=>({...item,actualQuantity:item.actualQuantity===""?order.materials.find(material=>material.materialId===item.materialId).requiredQuantity/order.plannedQuantity*lines.reduce((sum,line)=>sum+Number(line.approvedQuantity)+Number(line.rejectedQuantity),0):Number(item.actualQuantity),wastedQuantity:Number(item.wastedQuantity)})),
      laborCost:Number(laborCost),otherCost:Number(otherCost),
    });
  };
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        className="dialog production-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="complete-title"
      >
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">CONTROLE DE QUALIDADE</p>
            <h2 id="complete-title">Concluir {order.id}</h2>
            <p className="movement-balance">
              Peças aprovadas entram no estoque. Rejeitadas ficam registradas
              como perda.
            </p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="production-output-list">
            {lines.map((line, index) => {
              const variant = order.lines.find(
                (item) => item.variantId === line.variantId,
              );
              return (
                <div className="production-output" key={line.variantId}>
                  <b>
                    {variant.sku} · {variant.color} · {variant.size}
                  </b>
                    <small>Restantes: {variant.plannedQuantity-variant.producedQuantity-variant.rejectedQuantity}</small>
                  <label className="form-field">
                    <span>Aprovadas</span>
                    <input
                      type="number"
                      min="0"
                      max={variant.plannedQuantity-variant.producedQuantity-variant.rejectedQuantity}
                      step="1"
                      value={line.approvedQuantity}
                      onChange={(event) =>
                        setLines((current) =>
                          current.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  approvedQuantity: event.target.value,
                                }
                              : item,
                          ),
                        )
                      }
                      required
                    />
                  </label>
                  <label className="form-field">
                    <span>Rejeitadas</span>
                    <input
                      type="number"
                      min="0"
                      max={variant.plannedQuantity-variant.producedQuantity-variant.rejectedQuantity}
                      step="1"
                      value={line.rejectedQuantity}
                      onChange={(event) =>
                        setLines((current) =>
                          current.map((item, i) =>
                            i === index
                              ? {
                                  ...item,
                                  rejectedQuantity: event.target.value,
                                }
                              : item,
                          ),
                        )
                      }
                      required
                    />
                  </label>
                </div>
              );
            })}
          </div>
          {materials.length>0&&<><div className="purchase-lines-heading"><b>Consumo real de materiais</b></div><div className="table-scroll"><table><thead><tr><th>Material</th><th>Ficha da OP</th><th>Consumido</th><th>Perda incluída</th></tr></thead><tbody>{materials.map((item,index)=>{const material=order.materials.find(m=>m.materialId===item.materialId);return <tr key={item.materialId}><td>{material.material} ({material.unit})</td><td>{material.requiredQuantity.toLocaleString("pt-BR")}</td><td><input className="inline-number" aria-label={`Consumo ${material.material}`} type="number" min="0" step="0.001" placeholder="Usar ficha técnica" value={item.actualQuantity} onChange={e=>setMaterials(current=>current.map((value,i)=>i===index?{...value,actualQuantity:e.target.value}:value))}/></td><td><input className="inline-number" aria-label={`Perda ${material.material}`} type="number" min="0" step="0.001" value={item.wastedQuantity} onChange={e=>setMaterials(current=>current.map((value,i)=>i===index?{...value,wastedQuantity:e.target.value}:value))}/></td></tr>})}</tbody></table></div><small>Deixe o consumo vazio para calcular pela ficha técnica e pelas peças processadas.</small></>}
          <div className="form-grid"><label className="form-field"><span>Mão de obra efetiva (R$)</span><input type="number" min="0" step="0.01" value={laborCost} onChange={e=>setLaborCost(e.target.value)}/></label><label className="form-field"><span>Outros custos (R$)</span><input type="number" min="0" step="0.01" value={otherCost} onChange={e=>setOtherCost(e.target.value)}/></label></div>
          <label className="form-field production-note">
            <span>Observações de qualidade</span>
            <textarea
              rows="2"
              maxLength="1000"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <div className="dialog-actions">
            <span />
            <button
              type="button"
              className="button button-outline"
              onClick={onClose}
            >
              Cancelar
            </button>
            <button className="button button-primary">
              Registrar produção
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
