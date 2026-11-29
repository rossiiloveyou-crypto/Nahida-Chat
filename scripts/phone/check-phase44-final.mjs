import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {base,root,hash,sourceHashes,hashDifferences} from './verify-phase4.mjs'
const before=sourceHashes(),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const commands=[]
for(const [name,command] of [['typecheck','pnpm typecheck'],['audit','node scripts/phone/audit-channels.mjs --check']]){
 const file=path.join(base,'p44-final-'+name+'.log'),fd=fs.openSync(file,'w'),started=new Date().toISOString()
 const r=spawnSync(command,{cwd:root,env,shell:true,stdio:['ignore',fd,fd]});fs.closeSync(fd)
 commands.push({name,command,exit:r.status,signal:r.signal,started,finished:new Date().toISOString(),log:path.basename(file),sha256:hash(file)})
}
const after=sourceHashes(),sourceChanges=hashDifferences(before,after)
const result={status:commands.every(c=>c.exit===0)&&!sourceChanges.length?'PASS':'FAIL',commands,sourceHashes:after,sourceChanges}
fs.writeFileSync(path.join(base,'p44-final-checks.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,commands,sourceChanges}))
