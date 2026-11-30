import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync,execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {root,base,hash} from './verify-phase4.mjs'
const file=path.join(root,'docs/ui/ui-map-v1.json'),before=JSON.parse(fs.readFileSync(file,'utf8'))
const backup=path.join(base,'p43-v6-map-index-before-repair.json');assert.ok(!fs.existsSync(backup));fs.copyFileSync(file,backup)
const tracked=execFileSync('git',['show','HEAD:docs/ui/UI_MAP.md'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024}),historical={}
for(const section of tracked.split('\n## ')){
 const image=section.match(/!\[([^\]]+)\]\(\.\/ui-map-v([^-]+)-[^)]+\.png\)/);if(!image||image[1]==='UI 总览')continue
 const regions=[],targets=[];let mode=''
 for(const line of section.split('\n')){if(line==='### 区域')mode='regions';if(line==='### 元素')mode='targets';const row=line.match(/^\| ([^|]+) \| ([^|]+) \| x(-?[\d.]+) y(-?[\d.]+) ([\d.]+)x([\d.]+) \|$/);if(!row)continue;const item={top:Number(row[4]),left:Number(row[3]),width:Number(row[5]),height:Number(row[6])};if(mode==='regions')regions.push({...item,label:row[1].trim()+' '+row[2].trim()});if(mode==='targets')targets.push({...item,index:Number(row[1]),label:row[2].trim()})}
 historical[image[1]]={viewport:{width:1280,height:860},regions,targets,imageVersion:image[2],coordinateSource:'tracked HEAD UI_MAP.md; historical capture retained, not reverified in P4.3'}
}
const require=createRequire(import.meta.url),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const views=[{hash:'/settings/phone',name:'settings-phone-address',click:'[data-ui-target="手机访问开关"] input'}]
const log=path.join(base,'p43-v6-map-index-repair.log'),fd=fs.openSync(log,'wx');let capture
try{capture=spawnSync(require('electron'),['scripts/ui/generate-ui-map.cjs','--views='+JSON.stringify(views),'--only=settings-phone-address','--verify-p49'],{cwd:root,env,stdio:['ignore',fd,fd]})}finally{fs.closeSync(fd)}
const measured=JSON.parse(fs.readFileSync(file,'utf8'));const merged={...before,views:{...historical,...before.views,...measured.views}};fs.writeFileSync(file,JSON.stringify(merged,null,2)+'\n')
assert.equal(capture.status,0,'custom capture failed; original index restored and raw log retained')
for(const [name,value]of Object.entries(before.views))assert.equal(JSON.stringify(merged.views[name]),JSON.stringify(value),'changed preserved view '+name)
const doc=spawnSync(process.execPath,['scripts/ui/write-ui-map-md.cjs','docs/ui/ui-map-v1.json'],{cwd:root,env,stdio:'inherit'});assert.equal(doc.status,0)
const result={status:'PASS',captured:['settings-phone-address'],preservedMeasured:Object.keys(before.views).length,historicalRestored:Object.keys(historical).filter(k=>!before.views[k]),total:Object.keys(merged.views).length,log:path.basename(log),sha256:hash(file)}
fs.writeFileSync(path.join(base,'p43-v6-map-index-repair.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result))
