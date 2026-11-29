import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {root,base,hash,sourceHashes,immutableBaseline} from './verify-phase4.mjs'
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const sourceBefore=sourceHashes(),checks=[]
for(const [id,command] of [['typecheck','pnpm typecheck'],['renderer-build','pnpm exec electron-vite build'],['audit','node scripts/phone/audit-channels.mjs --check']]){
 const log=path.join(base,'p42-final-'+id+'.log'),fd=fs.openSync(log,'w'),started=new Date().toISOString()
 const r=spawnSync(command,{cwd:root,env,shell:true,stdio:['ignore',fd,fd],timeout:120000});fs.closeSync(fd)
 checks.push({id,command,exit:r.status,started,finished:new Date().toISOString(),log:path.basename(log),sha256:hash(log)})
}
const nav=JSON.parse(fs.readFileSync(path.join(base,'p42-navigation.json'),'utf8')),commands=JSON.parse(fs.readFileSync(path.join(base,'p42-commands.json'),'utf8'))
const views={};for(const shot of nav.screenshots){const name=shot.file.replace('-grid.png',''),width=name.includes('320')?320:390
 views[name]={viewport:{width,height:844},regions:[],elements:shot.locators.map((n,index)=>({index:index+1,label:n.label,tag:'recorded-target-or-region',top:n.rect.y,left:n.rect.x,width:n.rect.width,height:n.rect.height})),png:shot.file,cleanPng:shot.cleanFile,pngSha256:shot.sha256,cleanPngSha256:shot.cleanSha256,gate:shot.gate}
}
const map={version:'p42',projectRoot:root,theme:'dark',contentSize:{width:390,height:844},views,source:'paired HTTP/shim real CDP viewport; locators from production GridOverlay labels; per-view viewport authoritative'}
fs.writeFileSync(path.join(base,'p42-ui-map.json'),JSON.stringify(map,null,2)+'\n')
const snapshots=nav.screenshots.map(s=>({file:s.file,hashValid:hash(path.join(base,s.file))===s.sha256,cleanHashValid:hash(path.join(base,s.cleanFile))===s.cleanSha256}))
const sourceAfter=sourceHashes(),sourceDrift=Object.keys({...sourceBefore,...sourceAfter}).filter(k=>sourceBefore[k]!==sourceAfter[k])
const final={status:'STOPPED_A04_A06',accepted:false,at:new Date().toISOString(),functionalChecks:nav.checks.map(c=>({id:c.id,status:c.status})),desktop:{status:'FAIL',reason:'Exact dark PNG mismatch and AA/BB negative controls unstable; no tolerance applied',rows:nav.desktop,errors:nav.errors},regression:{originalReceipt:'p42-commands.json',originalStatus:commands.status,fullTestExit:commands.rawFullTestExit,fullBuildExit:commands.commands.find(c=>c.name==='build').code,fullBuildFailure:'EPERM: occupied out/snowluma-host owned by existing Electron app',sourceChangesDuringInitialRun:commands.sourceChanges,finalChecks:checks,finalSourceDrift:sourceDrift},baselineStable:Object.entries(immutableBaseline).every(([f,h])=>hash(path.join(base,f))===h),sourceHashes:sourceAfter,snapshots,pageErrors:nav.pageErrors,invalidMaps:[{path:'Nahida-Chat/docs/ui/phone-settings/ui-map-v1.json',reason:'Requested width390 but actual viewport888'},{path:'Nahida-Chat/docs/ui/phone-settings-390/ui-map-v1.json',reason:'Requested width390 but actual viewport882'}],notes:['P4.2 only; no next phase','BASELINE.txt and frozen P0 evidence unchanged','H-10 remains pending real Android','Existing CSS content overflow in nested model form is outside P4.2 scope; page-level width measured390']}
fs.writeFileSync(path.join(base,'p42-final.json'),JSON.stringify(final,null,2)+'\n')
console.log(JSON.stringify({status:final.status,accepted:false,finalChecks:checks.map(c=>({id:c.id,exit:c.exit})),functionalChecks:final.functionalChecks,baselineStable:final.baselineStable,sourceDrift,snapshots,pageErrors:final.pageErrors},null,2))
process.exitCode=checks.some(c=>c.exit!==0)||sourceDrift.length||!final.baselineStable?1:0
