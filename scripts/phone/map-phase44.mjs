import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {spawnSync,execFileSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {root,base,hash} from './verify-phase4.mjs'
const mapFile=path.join(root,'docs/ui/ui-map-v1.json')
const tracked=execFileSync('git',['show','HEAD:docs/ui/UI_MAP.md'],{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024})
const recovered={}
for(const section of tracked.split('\n## ')){
 const image=section.match(/!\[([^\]]+)\]\(\.\/ui-map-v([^-]+)-[^)]+\.png\)/)
 if(!image||image[1]==='UI 总览')continue
 const regions=[],targets=[];let mode=''
 for(const line of section.split('\n')){
  if(line==='### 区域')mode='regions';if(line==='### 元素')mode='targets'
  const row=line.match(/^\| ([^|]+) \| ([^|]+) \| x(-?[\d.]+) y(-?[\d.]+) ([\d.]+)x([\d.]+) \|$/)
  if(!row)continue
  const item={top:Number(row[4]),left:Number(row[3]),width:Number(row[5]),height:Number(row[6])}
  if(mode==='regions')regions.push({...item,label:row[1].trim()+' '+row[2].trim()})
  if(mode==='targets')targets.push({...item,index:Number(row[1]),label:row[2].trim()})
 }
 recovered[image[1]]={viewport:{width:1280,height:860},regions,targets,imageVersion:image[2],coordinateSource:'tracked HEAD UI_MAP.md; unchanged historical capture'}
}
assert.ok(Object.keys(recovered).length>40)
const before=JSON.parse(fs.readFileSync(mapFile,'utf8'))
const preserved={...recovered,...before.views}
const preserve=()=>{const current=JSON.parse(fs.readFileSync(mapFile,'utf8'));current.views={...preserved,...current.views};fs.writeFileSync(mapFile,JSON.stringify(current,null,2)+'\n')}
const require=createRequire(import.meta.url),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const views=[{hash:'/settings/phone',name:'settings-phone'},{hash:'/settings/phone',name:'settings-phone-lower',scrollY:650},{hash:'/settings/phone',name:'settings-phone-address',click:'[data-ui-target="手机访问开关"] input'}]
const log=path.join(base,'p44-map.log'),fd=fs.openSync(log,'w')
const commands=[]
try {
 if(process.argv.includes('--repair-index')){preserve();const r=spawnSync(process.execPath,['scripts/ui/write-ui-map-md.cjs','docs/ui/ui-map-v1.json'],{cwd:root,env,stdio:'inherit'});assert.equal(r.status,0);console.log(JSON.stringify({restoredViews:Object.keys(preserved).length}));process.exit(0)}
 for(const [command,args] of [[require('electron'),['scripts/ui/generate-ui-map.cjs','--views='+JSON.stringify(views),'--only='+views.map(v=>v.name).join(','),'--verify-p49']],[process.execPath,['scripts/ui/write-ui-map-md.cjs','docs/ui/ui-map-v1.json']]]) {
  const r=spawnSync(command,args,{cwd:root,env,stdio:['ignore',fd,fd]});commands.push({command,args,exit:r.status,signal:r.signal,error:r.error?.message});assert.equal(r.status,0,'Map command failed; see p44-map.log')
 }
  preserve()
 spawnSync(process.execPath,['scripts/ui/write-ui-map-md.cjs','docs/ui/ui-map-v1.json'],{cwd:root,env,stdio:['ignore',fd,fd]})
 const report=JSON.parse(fs.readFileSync(path.join(root,'docs/ui/ui-map-v1.json'),'utf8'))
 const view=report.views['settings-phone-address'];assert.ok(view)
 const controls=['手机地址区','本机自测行','本机自测地址','复制本机自测地址']
 const bounds=controls.map(label=>{const t=view.targets.find(t=>t.label===label);assert.ok(t&&t.width>0&&t.height>0,label);assert.ok(t.left>=0&&t.top>=0&&t.left+t.width<=view.viewport.width+1&&t.top+t.height<=view.viewport.height+1,label+' outside viewport');return t})
 const result={status:'PASS',commands,bounds,views:views.map(v=>v.name),preservedViews:Object.keys(preserved).length,mapSha256:hash(path.join(root,'docs/ui/ui-map-v1.json')),log:path.basename(log),logSha256:hash(log)}
 fs.writeFileSync(path.join(base,'p44-map.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result))
}finally{fs.closeSync(fd)}
