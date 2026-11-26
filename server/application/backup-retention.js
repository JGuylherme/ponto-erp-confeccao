import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";

export function cleanupExpiredBackups(env=process.env, now=Date.now()) {
  const root=resolve(env.BACKUP_DIRECTORY||"backups");
  const configured=Number(env.BACKUP_RETENTION_DAYS||14);
  const retentionDays=Math.max(1,Math.min(14,Number.isFinite(configured)?configured:14));
  if(!existsSync(root))return 0;
  const cutoff=now-retentionDays*86400000;let removed=0;
  for(const entry of readdirSync(root,{withFileTypes:true})){
    if(!entry.isDirectory())continue;
    const path=resolve(root,entry.name);
    if(path===root||!path.startsWith(`${root}/`))continue;
    try{if(statSync(path).mtimeMs<cutoff){rmSync(path,{recursive:true,force:true});removed++;}}catch{}
  }
  return removed;
}
