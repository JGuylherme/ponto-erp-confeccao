import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BYTES=5*1024*1024;
const TYPES=new Map([["application/pdf","pdf"],["image/jpeg","jpg"],["image/png","png"]]);
const PROJECT_ROOT=resolve(dirname(fileURLToPath(import.meta.url)),"../..");

export class FileStorageService{
 constructor(database){this.database=database;this.directory=resolve(process.env.UPLOADS_DIRECTORY||resolve(PROJECT_ROOT,"data/uploads"));mkdirSync(this.directory,{recursive:true,mode:0o700});}
 save(companyId,userId,entityType,entityId,input){
  if(entityType!=="sales_order"||typeof entityId!=="string")throw invalid("Tipo de anexo inválido.");
  if(!this.database.prepare("SELECT id FROM sales_orders WHERE id=? AND company_id=?").get(entityId,companyId))throw missing();
  const name=typeof input?.name==="string"?basename(input.name).slice(0,180):"comprovante";
  const mime=String(input?.type||"").toLowerCase();const extension=TYPES.get(mime);
  if(!extension||typeof input?.data!=="string")throw invalid("Anexe um PDF, JPEG ou PNG.");
  const encoded=input.data.replace(/^data:[^;,]+;base64,/,"");
  if(!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)||encoded.length>Math.ceil(MAX_BYTES*4/3)+8)throw invalid("O arquivo excede o limite de 5 MB ou está inválido.");
  const bytes=Buffer.from(encoded,"base64");
  if(!bytes.length||bytes.length>MAX_BYTES||!validMagic(bytes,mime))throw invalid("O conteúdo não corresponde ao tipo de arquivo selecionado.");
  const id=randomUUID(),storageKey=`${id}.${extension}`,path=resolve(this.directory,storageKey);
  try{
   writeFileSync(path,bytes,{flag:"wx",mode:0o600});
   this.database.prepare("INSERT INTO stored_files (id,company_id,entity_type,entity_id,storage_key,original_name,mime_type,byte_size,uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)").run(id,companyId,entityType,entityId,storageKey,name,mime,bytes.length,userId);
   return{id,name,mimeType:mime,byteSize:bytes.length};
  }catch(error){try{unlinkSync(path)}catch{};throw error;}
 }
 get(companyId,id){
  const row=this.database.prepare("SELECT id,entity_type AS entityType,entity_id AS entityId,storage_key AS storageKey,original_name AS name,mime_type AS mimeType,byte_size AS byteSize FROM stored_files WHERE id=? AND company_id=?").get(id,companyId);
  if(!row)return null;
  return{...row,bytes:readFileSync(resolve(this.directory,row.storageKey))};
 }
 remove(companyId,id){const row=this.database.prepare("SELECT storage_key FROM stored_files WHERE id=? AND company_id=?").get(id,companyId);if(!row)return;this.database.prepare("DELETE FROM stored_files WHERE id=? AND company_id=?").run(id,companyId);try{unlinkSync(resolve(this.directory,row.storage_key))}catch{}}
 removeStorageKey(key){if(typeof key!=="string"||basename(key)!==key)return;try{unlinkSync(resolve(this.directory,key))}catch{}}
}

function validMagic(bytes,mime){if(mime==="application/pdf")return bytes.subarray(0,5).toString()==="%PDF-";if(mime==="image/png")return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));if(mime==="image/jpeg")return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;return false;}
function invalid(message){const e=new Error(message);e.status=400;return e;}
function missing(){const e=new Error("Pedido não encontrado.");e.status=404;return e;}
