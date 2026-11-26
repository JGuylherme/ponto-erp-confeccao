import { database } from "./infrastructure/database.js";
import { SqliteRepository } from "./infrastructure/sqlite-repository.js";
import { AuthService } from "./application/auth-service.js";
import { RecordService } from "./application/record-service.js";
import { InventoryService } from "./application/inventory-service.js";
import { PurchaseService } from "./application/purchase-service.js";
import { FinanceService } from "./application/finance-service.js";
import { CustomerService } from "./application/customer-service.js";
import { ProductSpecificationService } from "./application/product-specification-service.js";
import { ProductionOrderService } from "./application/production-order-service.js";
import { SalesOrderService } from "./application/sales-order-service.js";
import { FacadeService } from "./application/facade-service.js";
import { SupplierService } from "./application/supplier-service.js";
import { ProductProfitabilityService } from "./application/product-profitability-service.js";
import { SalesRepresentativeService } from "./application/sales-representative-service.js";
import { EmployeeService } from "./application/employee-service.js";
import { ProductionWorkflowService } from "./application/production-workflow-service.js";
import { AnalyticsService } from "./application/analytics-service.js";
import { BillingService } from "./application/billing-service.js";
import { FileStorageService } from "./application/file-storage-service.js";
import { SupportService } from "./application/support-service.js";
import { cleanupExpiredBackups } from "./application/backup-retention.js";
import { createHttpApp } from "./http/app.js";

const auth = new AuthService(database);
auth.ensureInitialOwner();
const repository = new SqliteRepository(database);
const records = new RecordService(repository);
const inventory = new InventoryService(database);
const purchases = new PurchaseService(database, inventory);
const finance = new FinanceService(database);
const customers = new CustomerService(database);
const productSpecs = new ProductSpecificationService(database);
const productionOrders = new ProductionOrderService(database, inventory);
const salesOrders = new SalesOrderService(database);
const facades = new FacadeService(database);
const suppliers = new SupplierService(database);
const productProfitability = new ProductProfitabilityService(database);
const representatives = new SalesRepresentativeService(database);
const employees = new EmployeeService(database);
const productionWorkflow = new ProductionWorkflowService(database);
const analytics = new AnalyticsService(database);
const billing = new BillingService(database);
const files = new FileStorageService(database);
const support = new SupportService(database, files);
support.ensureInitialAdmin();
const app = createHttpApp({
  database,
  auth,
  records,
  inventory,
  purchases,
  finance,
  customers,
  productSpecs,
  productionOrders,
  salesOrders,
  facades,
  suppliers,
  productProfitability,
  representatives,
  employees,
  productionWorkflow,
  analytics,
  billing,
  files,
  support,
});
const port = Number(process.env.API_PORT || 3001);
const host = process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
const server=app.listen(port, host, () => {
  console.log(`Ponto API disponível em http://127.0.0.1:${port}`);
  if (!process.env.OWNER_EMAIL || !process.env.OWNER_PASSWORD)
    console.log(
      "Defina OWNER_EMAIL e OWNER_PASSWORD no .env para criar a primeira conta proprietária.",
    );
});
const retentionTimer=setInterval(()=>{try{const count=support.runRetentionCleanup();const backups=cleanupExpiredBackups();if(count)console.log(`Retenção LGPD: ${count} conta(s) encerrada(s) após o prazo.`);if(backups)console.log(`Rotação de segurança: ${backups} backup(s) vencido(s) removido(s).`);}catch(error){console.error("Falha na rotina de retenção:",error.message);}},60*60*1000);
retentionTimer.unref();
support.runRetentionCleanup();
cleanupExpiredBackups();
for(const signal of ["SIGTERM","SIGINT"]){process.on(signal,()=>server.close(()=>{clearInterval(retentionTimer);database.close();process.exit(0);}));}
