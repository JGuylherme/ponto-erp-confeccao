const args=new Map(process.argv.slice(2).map(arg=>{const [key,value="true"]=arg.replace(/^--/,"").split("=");return[key,value]}));
const value=(name,fallback)=>{const configured=args.get(name.toLowerCase())??process.env[`SEED_${name.replace(/[A-Z]/g,m=>`_${m}`).toUpperCase()}`];return Number(configured==null||configured===""?fallback:configured);};
export function getSeedConfig(){
  const size=args.get("size");
  const defaults=size==="small"?{companies:3,users:2,customers:5,suppliers:3,products:4,materials:5,orders:6,productionOrders:3,historicalMonths:3,randomSeed:12345}:size==="large"?{companies:3,users:8,customers:100,suppliers:20,products:60,materials:80,orders:250,productionOrders:80,historicalMonths:24,randomSeed:12345}:{companies:3,users:4,customers:25,suppliers:8,products:15,materials:20,orders:30,productionOrders:12,historicalMonths:12,randomSeed:12345};
  const config={companies:value("companies",defaults.companies),usersPerCompany:value("users",defaults.users),customersPerCompany:value("customers",defaults.customers),suppliersPerCompany:value("suppliers",defaults.suppliers),productsPerCompany:value("products",defaults.products),materialsPerCompany:value("materials",defaults.materials),ordersPerCompany:value("orders",defaults.orders),productionOrdersPerCompany:value("productionOrders",defaults.productionOrders),historicalMonths:value("historicalMonths",defaults.historicalMonths),randomSeed:value("randomSeed",defaults.randomSeed)};
  for(const [key,count] of Object.entries(config))if(key!=="randomSeed"&&(!Number.isInteger(count)||count<1||count>10000))throw new Error(`Parâmetro de seed inválido: ${key}.`);
  if(!Number.isInteger(config.randomSeed)||config.randomSeed<0||config.randomSeed>4294967295)throw new Error("randomSeed deve ser um inteiro entre 0 e 4294967295.");
  if(config.suppliersPerCompany<2)throw new Error("A seed precisa de pelo menos dois fornecedores por empresa para incluir uma facção.");
  return config;
}
export const resetRequested=args.has("reset");
