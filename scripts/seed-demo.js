import { randomUUID } from "node:crypto";
import { database } from "../server/infrastructure/database.js";
import { hashPassword } from "../server/application/auth-service.js";
import { CustomerService } from "../server/application/customer-service.js";
import { FinanceService } from "../server/application/finance-service.js";
import { FacadeService } from "../server/application/facade-service.js";
import { InventoryService } from "../server/application/inventory-service.js";
import { ProductSpecificationService } from "../server/application/product-specification-service.js";
import { ProductionOrderService } from "../server/application/production-order-service.js";
import { PurchaseService } from "../server/application/purchase-service.js";
import { SalesOrderService } from "../server/application/sales-order-service.js";
import { SalesRepresentativeService } from "../server/application/sales-representative-service.js";
import { EmployeeService } from "../server/application/employee-service.js";
import { SupplierService } from "../server/application/supplier-service.js";
import { RecordService } from "../server/application/record-service.js";
import { SqliteRepository } from "../server/infrastructure/sqlite-repository.js";
import { getSeedConfig, resetRequested } from "../server/seed/config.js";

if(process.env.NODE_ENV==="production")throw new Error("Seed bloqueado em NODE_ENV=production.");
const config=getSeedConfig();
const password=process.env.SEED_PASSWORD||"123456";
const random=generator(config.randomSeed);
const inventory=new InventoryService(database);
const purchases=new PurchaseService(database,inventory);
const specs=new ProductSpecificationService(database);
const production=new ProductionOrderService(database,inventory);
const sales=new SalesOrderService(database);
const representatives=new SalesRepresentativeService(database);
const employees=new EmployeeService(database);
const suppliers=new SupplierService(database);
const facades=new FacadeService(database);
const finance=new FinanceService(database);
const customersService=new CustomerService(database);
const recordsService=new RecordService(new SqliteRepository(database));
// Personas fixas para as 3 primeiras empresas seed (logins amigáveis para demo de multitenancy).
// Empresas extras além das 3 primeiras usam nomes e e-mails genéricos.
const fixedPersonas=[
  {companyName:"Confecção Horizonte",ownerName:"Ana Souza",ownerEmail:"ana@horizonte.test"},
  {companyName:"Ateliê Linha & Arte",ownerName:"Beatriz Almeida",ownerEmail:"bia@linhaearte.test"},
  {companyName:"Moda Tropical Ltda",ownerName:"Carlos Pereira",ownerEmail:"carlos@modatropical.test"},
];
const companyNames=["Confecção Horizonte","Ateliê Linha & Arte","Moda Tropical Ltda","Oficina do Ponto","Fios de Niterói"];
const firstNames=["Ana","Marina","Beatriz","Camila","Lívia","Rafaela","Juliana","Isabela","Clara","Helena","Carlos","Roberto"];
const surnames=["Silva","Souza","Almeida","Costa","Pereira","Ramos","Moura","Freitas","Carvalho","Teixeira"];
const productNames=["Conjunto Íris","Sutiã Aurora","Calcinha Serena","Body Brisa","Top Amora","Conjunto Jardim","Camisola Lua","Sutiã Olívia"];
const materialNames=["Microfibra","Renda floral","Elástico macio","Bojo moldado","Fecho triplo","Tule leve","Fita de cetim","Etiqueta de composição"];
const colors=["Preto","Nude","Vinho","Verde sálvia","Rosé","Azul-marinho"];
const sizes=["P","M","G","GG"];
const cities=["Nova Friburgo","Niterói","Bom Jardim","Cordeiro","Teresópolis","Rio de Janeiro"];
let generated=0;

if(resetRequested){const removed=resetGeneratedCompanies();console.log(`Dados de demonstração removidos: ${removed} empresas seed.`);}

for(let companyIndex=0;companyIndex<config.companies;companyIndex++){
  const companyId=`seed-company-${String(companyIndex+1).padStart(4,"0")}`;
  if(database.prepare("SELECT 1 FROM companies WHERE id=?").get(companyId)){console.log(`${companyId} já existe; preservada. Use db:seed:reset para recriar as empresas seed.`);continue;}
  const buildCompany=database.transaction(()=>{
  const persona=fixedPersonas[companyIndex];
  const companyName=persona?persona.companyName:companyNames[companyIndex%companyNames.length]+(companyIndex>=companyNames.length?` ${companyIndex+1}`:"");
  const userIds=[];
  database.transaction(()=>{
    database.prepare("INSERT INTO companies (id,name) VALUES (?,?)").run(companyId,companyName);
    for(let i=0;i<config.usersPerCompany;i++){
      const userId=randomUUID();userIds.push(userId);
      const role=i===0?"owner":i%4===1?"manager":i%4===2?"production":"sales";
      // Para as 3 primeiras empresas usa identidade fixa no usuário owner (i===0); demais usuários são genéricos.
      const name=persona&&i===0?persona.ownerName:`${firstNames[(companyIndex+i)%firstNames.length]} ${surnames[(i+companyIndex*2)%surnames.length]}`;
      const email=persona&&i===0?persona.ownerEmail:`seed.${companyIndex+1}.${i+1}@example.test`;
      database.prepare("INSERT INTO users (id,name,email,password_hash,role,company_id) VALUES (?,?,?,?,?,?)")
        .run(userId,name,email,hashPassword(password),role,companyId);
    }
  })();
  const userId=userIds[0];
  const supplierIds=[];
  for(let i=0;i<config.suppliersPerCompany;i++)supplierIds.push(recordsService.create(companyId,"suppliers",{
    name:i===0?"Têxtil Serrana":i===1?"Facção Costura Fina":`Parceiro ${companyIndex+1}-${i+1}`,
    type:i===0?"Matéria-prima":i===1?"Facção · Costura":i%3===0?"Facção · Acabamento":"Aviamentos",
    contact:`(22) 9${String(10000000+Math.floor(random()*89999999)).slice(0,8)}`,
    city:cities[Math.floor(random()*cities.length)],
  },userId).id);
  const facadeSupplierId=supplierIds.find(id=>String(database.prepare("SELECT json_extract(payload,'$.type') AS type FROM records WHERE id=?").get(id).type).toLocaleLowerCase("pt-BR").includes("facção"))??supplierIds[0];
  if(supplierIds[0])suppliers.evaluate(companyId,userId,supplierIds[0],{rating:4,quality:4,onTime:true,notes:"Avaliação inicial do fornecedor."});
  const employee=employees.create(companyId,userId,{name:`${firstNames[(companyIndex+2)%firstNames.length]} ${surnames[(companyIndex+3)%surnames.length]}`,role:"Produção"});
  const representative=representatives.create(companyId,userId,{name:`${firstNames[(companyIndex+4)%firstNames.length]} ${surnames[(companyIndex+5)%surnames.length]}`,email:`representante.${companyIndex+1}@example.test`,commissionRate:5});
  const materialIds=[];
  for(let i=0;i<config.materialsPerCompany;i++)materialIds.push(recordsService.create(companyId,"materials",{
    name:materialNames[i%materialNames.length]+(i>=materialNames.length?` ${Math.floor(i/materialNames.length)+1}`:""),supplier:"Têxtil Serrana",unit:i%5===0?"un":"m",category:i%3===0?"Tecido":i%3===1?"Aviamento":"Embalagem",location:`Prateleira ${String.fromCharCode(65+i%5)}-${i+1}`,minimum:30,unitCost:round(2+random()*18),
  },userId).id);
  for(const materialId of materialIds)inventory.move(companyId,userId,materialId,{direction:"in",quantity:500,reason:"Saldo inicial de demonstração",reference:"SEED"});
  const productIds=[];const variantsByProduct=[];const variantPrice=new Map();
  for(let i=0;i<config.productsPerCompany;i++){
    const name=productNames[i%productNames.length]+(i>=productNames.length?` ${Math.floor(i/productNames.length)+1}`:"");
    const product=recordsService.create(companyId,"products",{code:`MOD-${companyIndex+1}-${String(i+1).padStart(4,"0")}`,name,category:i%2?"Moda íntima":"Lingerie",sizes:"P · M · G · GG",colors:"Preto · Nude",price:round(39.9+random()*100)},userId);
    productIds.push(product.id);
    const variants=[];
    for(let j=0;j<2;j++){
      const variant=specs.addVariant(companyId,userId,product.id,{sku:`${companyIndex+1}-${i+1}-${j+1}`,color:colors[(i+j)%colors.length],size:sizes[j]});
      variants.push(variant);variantPrice.set(variant.id,Number(product.price));
    }
    specs.saveRecipe(companyId,userId,product.id,{estimatedMinutes:25+Math.floor(random()*45),laborCostPerPiece:round(5+random()*12),instructions:"Conferir medidas e acabamento antes de embalar.",lines:[{materialId:materialIds[i%materialIds.length],quantityPerPiece:0.18+random()*0.2}],costLines:[{category:"packaging",description:"Embalagem individual",costPerPiece:round(.4+random()*.8)},{category:"overhead",description:"Rateio de energia e operação",costPerPiece:round(.3+random()*.7)}]});
    variantsByProduct.push(variants);
  }
  for(let i=0;i<config.customersPerCompany;i++){
    const name=`${firstNames[Math.floor(random()*firstNames.length)]} ${surnames[Math.floor(random()*surnames.length)]} ${i+1}`;
    customersService.create(companyId,userId,{name,document:cpf(String(100000000+i+companyIndex*100000)),phone:`(22) 9${String(10000000+Math.floor(random()*89999999)).slice(0,8)}`,email:`compras.${companyIndex+1}.${i+1}@example.test`,city:cities[Math.floor(random()*cities.length)],state:"RJ"});
  }
  const customerIds=customersService.list(companyId).map(item=>item.id);
  const purchase=purchases.create(companyId,userId,{supplierId:supplierIds[0],reference:"Compra seed",dueDate:dateOffset(14),lines:materialIds.slice(0,Math.min(5,materialIds.length)).map(materialId=>({materialId,quantity:50,unitCost:5.25}))});
  purchases.approve(companyId,userId,purchase.id);
  purchases.receive(companyId,userId,purchase.id,purchase.lines.map(line=>({lineId:line.id,quantity:line.quantity})));

  // Build saleable finished stock in complete, traceable production orders.
  const requiredPerVariant=Math.ceil(config.ordersPerCompany/(config.productsPerCompany*2))*2+4;
  for(let i=0;i<productIds.length;i++){
    const output=variantsByProduct[i].map(variant=>({variantId:variant.id,quantity:requiredPerVariant}));
    const op=production.create(companyId,userId,{productId:productIds[i],assignedEmployeeId:employee.id,dueDate:dateOffset(10),lines:output,notes:"Produção inicial para estoque de demonstração."});
    for(const stage of ["separation","cutting","sewing","finishing","quality"])production.advance(companyId,userId,op.id,stage);
    production.complete(companyId,userId,op.id,{lines:output.map(line=>({variantId:line.variantId,approvedQuantity:line.quantity,rejectedQuantity:0})),notes:"Lote de demonstração aprovado."});
  }

  // Generate work at different stages; a real pending facade batch remains open.
  for(let i=0;i<config.productionOrdersPerCompany;i++){
    const productIndex=i%productIds.length;const variants=variantsByProduct[productIndex];
    const lines=variants.map(variant=>({variantId:variant.id,quantity:2+Math.floor(random()*4)}));
    const op=production.create(companyId,userId,{productId:productIds[productIndex],assigned:i%2?"Equipe interna":"Facção Costura Fina",assignedEmployeeId:i%2?employee.id:null,dueDate:dateOffset(5+Math.floor(random()*25)),priority:i%5===0?"Alta":"Normal",lines});
    const target=i<2?"sewing":i%3===0?"sewing":i%3===1?"cutting":"separation";
    for(const stage of ["separation","cutting","sewing"]){if(target==="separation"&&stage==="separation")break;production.advance(companyId,userId,op.id,stage);if(stage===target)break;}
    if(i===0)production.recordProgress(companyId,userId,op.id,{processedQuantity:Math.min(2,op.plannedQuantity),approvedQuantity:Math.min(2,op.plannedQuantity),rejectedQuantity:0,employeeId:employee.id,laborCost:8,notes:"Apontamento de costura de demonstração."});
    if(i<2&&facadeSupplierId){const dispatchLines=lines.map(line=>({variantId:line.variantId,quantity:Math.min(1,line.quantity)}));const batch=facades.create(companyId,userId,{productionOrderId:op.id,supplierId:facadeSupplierId,stage:"sewing",dueDate:dateOffset(4),lines:dispatchLines,notes:i===0?"Envio aguardando retorno.":"Envio para demonstração de retorno parcial."});if(i===1){facades.receive(companyId,userId,batch.id,{returnDate:dateOffset(-1),serviceUnitCost:2.5,lines:batch.lines.map(line=>({lineId:line.lineId,approvedQuantity:line.sentQuantity,rejectedQuantity:0})),notes:"Retorno recebido."});}}
  }

  for(let i=0;i<config.ordersPerCompany;i++){
    const productIndex=i%productIds.length;const variant=variantsByProduct[productIndex][Math.floor(i/productIds.length)%2];
    const customerId=customerIds[i%customerIds.length];const isQuote=i%7===0;const order=sales.create(companyId,userId,{customerId,orderDate:dateOffset(-Math.floor(random()*config.historicalMonths*30)),dueDate:dateOffset(10),quoteValidUntil:isQuote?dateOffset(14):null,isQuote,discountAmount:i%5===0?2:0,freightAmount:i%3===0?5:0,paymentMethod:i%2?"Pix":"Boleto",installmentCount:i%5===0?2:1,representativeId:representative.id,notes:"Pedido de demonstração.",lines:[{variantId:variant.id,quantity:1+Math.floor(random()*2),unitPrice:variantPrice.get(variant.id)}]});
    if(!isQuote&&i%6!==0){sales.confirm(companyId,userId,order.id);if(i%4===0)sales.deliver(companyId,userId,order.id,{lines:[{lineId:order.lines[0].id,quantity:1}],shipment:{carrier:"Transportadora local",trackingCode:`SEED-${i+1}`,proofReference:`Comprovante seed ${i+1}`}});}
  }
  const receivables=finance.list(companyId,"receivable");
  for(const entry of receivables.filter((entry,i)=>i%5===0&&entry.balance>0))finance.pay(companyId,userId,entry.id,{amount:Math.min(5,entry.balance),paidAt:dateOffset(-1),method:"PIX"});
  validateSeedCompany(companyId,config);
  generated++;
  console.log(`${companyName}: ${config.usersPerCompany} usuários, ${config.customersPerCompany} clientes, ${productIds.length} produtos, ${config.ordersPerCompany} pedidos, ${config.productionOrdersPerCompany} OPs.`);
  });
  buildCompany();
}

if(generated){
  console.log("\n╔══════════════════════════════════╤══════════════════════════════════╤══════════════════╗");
  console.log("║ Confecção                        │ E-mail (owner)                   │ Senha            ║");
  console.log("╠══════════════════════════════════╪══════════════════════════════════╪══════════════════╣");
  for(let i=0;i<Math.min(config.companies,3);i++){
    const p=fixedPersonas[i];
    const email=p?p.ownerEmail:`seed.${i+1}.1@example.test`;
    const name=p?p.companyName:companyNames[i%companyNames.length];
    console.log(`║ ${name.padEnd(32)} │ ${email.padEnd(32)} │ ${password.padEnd(16)} ║`);
  }
  if(config.companies>3)for(let i=3;i<config.companies;i++)console.log(`║ ${(companyNames[i%companyNames.length]).padEnd(32)} │ ${ `seed.${i+1}.1@example.test`.padEnd(32)} │ ${password.padEnd(16)} ║`);
  console.log("╚══════════════════════════════════╧══════════════════════════════════╧══════════════════╝");
}
console.log(`Seed reproduzível: ${config.randomSeed}. Empresas criadas: ${generated}.`);

function validateSeedCompany(companyId,seedConfig){
  const count=(sql,...params)=>database.prepare(sql).get(...params).count;
  const expected={customers:seedConfig.customersPerCompany,products:seedConfig.productsPerCompany,materials:seedConfig.materialsPerCompany,variants:seedConfig.productsPerCompany*2,recipes:seedConfig.productsPerCompany,salesOrders:seedConfig.ordersPerCompany,productionOrders:seedConfig.productsPerCompany+seedConfig.productionOrdersPerCompany};
  const actual={
    customers:count("SELECT COUNT(*) AS count FROM customers WHERE company_id=?",companyId),
    products:count("SELECT COUNT(*) AS count FROM records WHERE company_id=? AND collection='products'",companyId),
    materials:count("SELECT COUNT(*) AS count FROM records WHERE company_id=? AND collection='materials'",companyId),
    variants:count("SELECT COUNT(*) AS count FROM product_variants WHERE company_id=?",companyId),
    recipes:count("SELECT COUNT(*) AS count FROM product_recipes WHERE company_id=? AND status='active'",companyId),
    salesOrders:count("SELECT COUNT(*) AS count FROM sales_orders WHERE company_id=?",companyId),
    productionOrders:count("SELECT COUNT(*) AS count FROM production_orders WHERE company_id=?",companyId),
  };
  for(const [entity,quantity] of Object.entries(expected))if(actual[entity]!==quantity)throw new Error(`Seed inconsistente em ${companyId}: ${entity} esperado ${quantity}, encontrado ${actual[entity]}.`);
  if(count("SELECT COUNT(*) AS count FROM purchases WHERE company_id=? AND status='received'",companyId)<1)throw new Error(`Seed sem compra recebida em ${companyId}.`);
  if(count("SELECT COUNT(*) AS count FROM financial_entries WHERE company_id=? AND entry_type='payable'",companyId)<1)throw new Error(`Seed sem conta a pagar em ${companyId}.`);
  if(count("SELECT COUNT(*) AS count FROM inventory_movements WHERE company_id=?",companyId)<seedConfig.materialsPerCompany)throw new Error(`Seed sem movimentações iniciais de estoque em ${companyId}.`);
  const invalidReferences=database.prepare("PRAGMA foreign_key_check").all();
  if(invalidReferences.length)throw new Error(`Seed gerou ${invalidReferences.length} referência(s) inválida(s).`);
}

function resetGeneratedCompanies(){
  const ids=database.prepare("SELECT id FROM companies WHERE id LIKE 'seed-company-%'").all().map(row=>row.id);if(!ids.length)return 0;
  const placeholders=ids.map(()=>"?").join(",");
  database.transaction(()=>{
    const userIds=database.prepare(`SELECT id FROM users WHERE company_id IN (${placeholders})`).all(...ids).map(row=>row.id);
    if(userIds.length){const users=userIds.map(()=>"?").join(",");database.prepare(`DELETE FROM sessions WHERE user_id IN (${users})`).run(...userIds);}
    for(const table of ["financial_payments","sales_installments","sales_commissions","sales_shipments","sales_order_cost_snapshots","financial_entries","sales_stock_movements","sales_order_lines","sales_orders","supplier_evaluations","facade_return_lines","facade_returns","facade_batch_lines","facade_batches","finished_goods_movements","production_material_consumptions","production_events","production_material_reservations","production_order_lines","production_orders","employees","production_stage_definitions","sales_representatives","product_recipe_cost_lines","product_recipe_lines","product_recipes","product_variants","purchase_lines","purchases","inventory_movements","customers","audit_logs"]){database.prepare(`DELETE FROM ${table} WHERE company_id IN (${placeholders})`).run(...ids);}
    database.prepare(`DELETE FROM records WHERE company_id IN (${placeholders})`).run(...ids);
    database.prepare(`DELETE FROM users WHERE company_id IN (${placeholders})`).run(...ids);
    database.prepare(`DELETE FROM companies WHERE id IN (${placeholders})`).run(...ids);
  })();return ids.length;
}
function generator(seed){let state=seed>>>0;return()=>{state=(1664525*state+1013904223)>>>0;return state/4294967296;};}
function dateOffset(days){const date=new Date();date.setDate(date.getDate()+days);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;}
function round(value){return Math.round((value+Number.EPSILON)*100)/100;}
function cpf(base){const digits=[...base].map(Number);const calc=(values,weight)=>{const r=values.reduce((sum,n)=>sum+n*weight--,0)*10%11;return r===10?0:r;};const first=calc(digits,10);const second=calc([...digits,first],11);return `${base}${first}${second}`;}
