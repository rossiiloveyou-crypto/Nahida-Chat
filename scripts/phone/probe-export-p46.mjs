#!/usr/bin/env node
/** P3.5: real transfer service, real TCP routes, original desktop implementation at d9da6c3.
 * Native dialogs only are controlled; all files/data live in an isolated temporary fixture.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import http from 'node:http'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { loadEsbuild } from '../test/qq-test-util.mjs'
const require=createRequire(import.meta.url)
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const evidence=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p46-export-'))
const rows=[],stamp=1795910000000
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const source=file=>JSON.stringify(path.join(root,file).replaceAll('\\','/'))
let server
const check=async(id,work)=>{const detail=await work();rows.push({id,status:'PASS',...detail});console.log('PASS '+id)}
try {
 const data=path.join(temp,'data'),renderer=path.join(temp,'renderer')
 fs.mkdirSync(data);fs.mkdirSync(renderer);fs.writeFileSync(path.join(renderer,'index.html'),'<!doctype html><title>P35</title>')
 fs.writeFileSync(path.join(data,'settings.json'),JSON.stringify({userName:'本机用户',defaultCharacterId:'fixture',memory:{enabled:false},bridge:{enabled:false}}))
 const messages=['user','assistant','system','narration'].map((role,i)=>({id:'m'+i,role,content:' '+role+'\n中文 🧭 <game>原文</game>\\"\u0000',createdAt:1700000000000+i,status:'done',reasoning:'思考',warnings:['保留'],toolCalls:[]}))
 const sessions=['中文会话','中文会话','中文会话-2'].map((title,i)=>({id:'session-'+i,title,mode:i===1?'agent':'chat',characterId:'fixture',workspaceId:null,createdAt:1700000000000+i,updatedAt:1700000000100+i,messages}))
 sessions.push({...sessions[0],id:'qq:100:private:200',title:'渠道不导出'})
 fs.writeFileSync(path.join(data,'sessions.json'),JSON.stringify(sessions))
 const entry=path.join(temp,'entry.ts')
 const exports=[['PhoneServer','src/main/features/phone/server.ts'],['PhoneTokenStore','src/main/features/phone/token.ts'],['registry','src/main/features/phone/registry.ts'],['allowed','src/main/features/phone/whitelist.generated.ts'],['transferService,buildExportArtifacts','src/main/features/transfer/service.ts'],['chatService','src/main/features/chat/chatService.ts'],['settingsStore','src/main/features/settings/settingsStore.ts']]
 fs.writeFileSync(entry,exports.map(([names,file])=>'export { '+names+' } from '+source(file)).join('\n'))
 const esbuild=loadEsbuild(),bundle=path.join(temp,'current.cjs'),oldBundle=path.join(temp,'original.cjs')
 const options={entryPoints:[entry],bundle:true,platform:'node',format:'cjs',external:['electron'],alias:{'@shared':path.join(root,'src/shared')},logLevel:'silent'}
 await esbuild.build({...options,outfile:bundle})
 const original=execFileSync('git',['show','d9da6c3:src/main/features/transfer/service.ts'],{cwd:root,encoding:'utf8'})
 const oldEntry=path.join(temp,'original.ts');fs.writeFileSync(oldEntry,'export { transferService } from '+source('src/main/features/transfer/service.ts')+';export {chatService} from '+source('src/main/features/chat/chatService.ts'))
 await esbuild.build({...options,entryPoints:[oldEntry],outfile:oldBundle,plugins:[{name:'desktop-anchor',setup(build){build.onLoad({filter:/[\\/]features[\\/]transfer[\\/]service\.ts$/},args=>({contents:original,loader:'ts',resolveDir:path.dirname(args.path)}))}}]})
 let dialogPath='',cancelled=false,dialogCalls=[]
 const electron={app:{getPath:()=>data,getAppPath:()=>root,getName:()=>'Nahida Chat',getVersion:()=>'1.3.0',isPackaged:false,on(){},whenReady:async()=>{}},
 safeStorage:{isEncryptionAvailable:()=>false},shell:{openPath:async()=>'',openExternal:async()=>''},
 dialog:{showSaveDialog:async options=>{dialogCalls.push(options);return{canceled:cancelled,filePath:dialogPath}},showOpenDialog:async()=>({canceled:true,filePaths:[]})},
 BrowserWindow:{getAllWindows:()=>[],fromWebContents:()=>null},nativeTheme:{shouldUseDarkColors:false,on(){}},ipcMain:{handle(){},on(){}}}
 const Module=require('node:module'),load=Module._load
 let mod,old
 try{Module._load=function(name,...args){return name==='electron'?electron:load.call(this,name,...args)};mod=require(bundle);old=require(oldBundle)}finally{Module._load=load}
 mod.chatService.listSessions();old.chatService.listSessions();mod.settingsStore.get()
 let now=1000
 const tokens=new mod.PhoneTokenStore(path.join(data,'devices.json'),()=>now)
 const one=tokens.pair(tokens.pairing().pairingCode,'one'),two=tokens.pair(tokens.pairing().pairingCode,'two')
 for(const channel of mod.allowed.keys())mod.registry.set(channel,()=>null)
 server=new mod.PhoneServer({rendererRoot:renderer,tokens,settings:()=>mod.settingsStore.get()})
 const blocker=http.createServer();await new Promise(done=>blocker.listen(0,'127.0.0.1',done));const port=blocker.address().port;await new Promise(done=>blocker.close(done));await server.start(port)
 const base='http://127.0.0.1:'+server.port
 const request=async(url,token,body)=>{
  const response=await fetch(base+url,{method:body===undefined?'GET':'POST',headers:{Origin:base,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)})
  return{status:response.status,headers:Object.fromEntries(response.headers),bytes:Buffer.from(await response.arrayBuffer())}
 }
 const ticket=async payload=>{const r=await request('/api/export/ticket',one.token,payload);assert.equal(r.status,200,r.bytes.toString());return JSON.parse(r.bytes).ticket}
 const frozen=async fn=>{const saved=Date.now;Date.now=()=>stamp;try{return await fn()}finally{Date.now=saved}}
 const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)])
 const snapshot=()=>Object.fromEntries(walk(data).map(file=>[path.relative(data,file),digest(fs.readFileSync(file))]))
 for(const [id,payload]of [['A-01',{scope:'current',format:'nc',sessionId:'session-0'}],['A-02',{scope:'current',format:'st',sessionId:'session-0'}],['A-03',{scope:'all',format:'nc'}],['A-04',{scope:'all',format:'st'}]]){
  await check(id,async()=>{
   const out=path.join(temp,id);fs.mkdirSync(out);dialogPath=path.join(out,payload.format==='nc'?'中文会话.nc.json':'中文会话.jsonl')
   const desktop=await frozen(()=>mod.transferService.export(payload));assert.equal(desktop.ok,true,JSON.stringify(desktop))
   const before=snapshot(),t=await ticket(payload),response=await frozen(()=>request('/api/export?ticket='+t))
   assert.equal(response.status,200,response.bytes.toString());assert.match(response.headers['content-disposition'],/^attachment; filename\*=UTF-8''/);assert.equal(response.headers['cache-control'],'no-store');assert.deepEqual(snapshot(),before)
   if(payload.scope==='all'&&payload.format==='st'){
    assert.equal(response.headers['content-type'],'application/zip')
    const zip=path.join(temp,'export.zip');fs.writeFileSync(zip,response.bytes)
    const pnpm=path.join(root,'node_modules/.pnpm'),zipPackage=fs.readdirSync(pnpm).find(name=>name.startsWith('adm-zip@'))
    const AdmZip=require(path.join(pnpm,zipPackage,'node_modules/adm-zip')),archive=new AdmZip(response.bytes)
    const listed=archive.getEntries().map(entry=>entry.entryName)
    const tar=spawnSync('tar',['-tf',zip]);assert.equal(tar.status,0,tar.stderr.toString())
    const tarNames=new TextDecoder('gb18030').decode(tar.stdout).trim().split(/\r?\n/)
    assert.deepEqual(new Set(tarNames),new Set(listed))
    for(const entry of archive.getEntries())assert.deepEqual(entry.getData(),fs.readFileSync(path.join(out,entry.entryName)))
    assert.equal(listed.length,3);assert.deepEqual(new Set(listed),new Set(desktop.fileNames))
    const expanded=path.join(temp,'expanded')
    const literal=value=>"'"+value.replaceAll("'","''")+"'"
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Expand-Archive -LiteralPath '+literal(zip)+' -DestinationPath '+literal(expanded)],{encoding:'utf8'})
    const files=desktop.fileNames.map(name=>{const expected=fs.readFileSync(path.join(out,name)),actual=fs.readFileSync(path.join(expanded,name));assert.deepEqual(actual,expected);return{name,sha256:digest(actual)}})
    assert.equal(fs.readdirSync(expanded).length,3)
    rows.push({id:'A-05',status:'PASS',readers:['Windows bsdtar -tf (native GBK stdout decoded)','adm-zip 0.6.1 entry data + CRC','Windows PowerShell Expand-Archive'],supplementaryEmojiLimitation:'Windows tar rejects emoji names even in PowerShell-produced control ZIP; see p35 ZIP diagnostic report',utf8Names:listed,files})
    return{contentType:response.headers['content-type'],files,desktopSessionCount:desktop.sessionCount,noHostWrites:true}
   }
   const expected=fs.readFileSync(path.join(out,desktop.fileNames[0]));assert.deepEqual(response.bytes,expected)
   return{sha256:digest(expected),contentType:response.headers['content-type'],noHostWrites:true,clock:'fixed Date.now for volatile exportedAt metadata'}
  })
 }
 await check('A-06-A-07-ticket-admission-and-no-files',async()=>{
  const before=snapshot(),payload={scope:'current',format:'st',sessionId:'session-0'}
  for(const url of ['/api/export','/api/export?ticket='+'a'.repeat(64)])assert.equal((await request(url)).status,401)
  const expired=await ticket(payload);now+=60000;assert.equal((await request('/api/export?ticket='+expired)).status,401)
  const bound=await ticket(payload);assert.equal((await request('/api/export?ticket='+bound,two.token)).status,401)
  assert.equal((await request('/api/export?ticket='+bound,one.token)).status,200)
  assert.equal((await request('/api/export?ticket='+bound)).status,401)
  const exportsOnly=await ticket(payload);assert.equal((await request('/api/events?ticket='+exportsOnly)).status,401);assert.equal((await request('/api/export?ticket='+exportsOnly)).status,200)
  const event=tokens.issueTicket(one.device.id);assert.equal((await request('/api/export?ticket='+event.ticket)).status,401);assert.equal(tokens.consumeTicket(event.ticket,'events').id,one.device.id)
  const duplicate=await ticket(payload);assert.equal((await request('/api/export?ticket='+duplicate+'&ticket='+duplicate)).status,401)
  const revoked=await ticket(payload);tokens.revoke(one.device.id);assert.equal((await request('/api/export?ticket='+revoked)).status,401)
  assert.deepEqual(snapshot(),{...before,'devices.json':digest(fs.readFileSync(path.join(data,'devices.json')))})
  return{missing:true,wrong:true,expired:true,otherDevice:true,replay:true,purposeIsolation:true,revoked:true,noExportFiles:true}
 })
 await check('request-shape-bound-selection-and-per-purpose-cap',async()=>{
  const valid={scope:'current',format:'st',sessionId:'session-0'}
  for(const input of [{scope:'all',format:'xml'},{scope:'current',format:'nc'},{...valid,path:'C:/must-not-write'},{scope:'all',format:'nc',sessionId:'session-0'}])assert.equal((await request('/api/export/ticket',two.token,input)).status,400)
  assert.equal((await request('/api/export/ticket',undefined,valid)).status,401)
  const t=JSON.parse((await request('/api/export/ticket',two.token,valid)).bytes).ticket
  const immutable=await request('/api/export?ticket='+t+'&scope=all&format=nc&sessionId=other');assert.equal(immutable.status,200);assert.equal(immutable.headers['content-type'],'application/x-ndjson')
  const event=tokens.issueTicket(two.device.id)
  for(let i=0;i<5;i++)tokens.issueTicket(two.device.id,'export',valid)
  assert.equal(tokens.consumeTicket(event.ticket,'events').id,two.device.id)
  for(const sessionId of ['missing','qq:100:private:200']){
   const t=tokens.issueTicket(two.device.id,'export',{...valid,sessionId});const response=await request('/api/export?ticket='+t.ticket);assert.equal(response.status,400);assert.ok(JSON.parse(response.bytes).reason)
  }
  return{strictShape:true,unauthenticatedTicketStatus:401,queryCannotChangeSelection:true,exportTicketsDoNotEvictEvents:true,missingAndChannelSessionsRejected:true}
 })
 await check('A-10-desktop-original-anchor-behavior',async()=>{
  const results=[]
  for(const format of ['nc','st'])for(const scope of ['current','all']){
   const payload={format,scope,...(scope==='current'?{sessionId:'session-0'}:{})},runs=[]
   for(const [name,service]of [['anchor',old.transferService],['current',mod.transferService]]){
    const out=path.join(temp,name+'-'+scope+'-'+format);fs.mkdirSync(out)
    dialogPath=path.join(out,'用户选择'+(format==='nc'?'.nc.json':'.jsonl'));fs.writeFileSync(dialogPath,'existing sentinel')
    const result=await frozen(()=>service.export(payload));assert.equal(result.ok,true,JSON.stringify(result))
    runs.push({result,dialog:dialogCalls.at(-1),files:result.fileNames.map(file=>({file,sha256:digest(fs.readFileSync(path.join(out,file)))}))})
   }
   assert.deepEqual(runs[1],runs[0]);results.push({scope,format,...runs[1]})
  }
  cancelled=true;const count=dialogCalls.length
  assert.equal((await mod.transferService.export({scope:'all',format:'nc'})).cancelled,true);assert.equal(dialogCalls.length,count+1);cancelled=false
  return{anchor:'d9da6c3',originalSourceSha256:digest(original),results,cancelled:true}
 })
 await check('A-09-shim-navigation-storage-and-unsupported',async()=>{
  const storage=new Map([['nc.phone.token',two.token]]),requests=[],navigations=[]
  const window={sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},location:{assign:url=>navigations.push(url)},matchMedia:()=>({matches:false}),addEventListener(){},fetch:async(url,options)=>{requests.push({url,options});return{status:200,ok:true,json:async()=>({ticket:'b'.repeat(64)})}}}
  const build=await esbuild.build({entryPoints:[path.join(root,'src/renderer/src/phone/nahida-web.ts')],bundle:true,platform:'browser',format:'cjs',alias:{'@shared':path.join(root,'src/shared')},write:false,logLevel:'silent'})
  const module={exports:{}};vm.runInNewContext(build.outputFiles[0].text,{module,exports:module.exports,window,URLSearchParams})
  const api=module.exports.createWebNahidaApi(),before=[...storage]
  await window.__ncPhone.downloadExport({scope:'all',format:'st'})
  assert.equal(requests.length,1);assert.equal(requests[0].url,'/api/export/ticket');assert.equal(requests[0].options.headers.Authorization,undefined);assert.equal(requests[0].options.credentials,'same-origin')
  assert.deepEqual(navigations,['/api/export?ticket='+'b'.repeat(64)]);assert.deepEqual([...storage],before)
  await assert.rejects(api.transfer.export({scope:'all',format:'st'}),error=>error.name==='PhoneUnsupportedError'&&/下载按钮/.test(error.reason));assert.equal(requests.length,1)
  return{oneNavigation:true,onlyTicketFetched:true,noBlob:true,storageUnchanged:true,transferExportUnsupported:true,browserEvidence:'Content-Disposition verified on actual TCP download; native Chromium separately'}
 })
 await server.stop();server=null
 // Separate fresh worker measures the request, not esbuild or a giant fixture writer.
 const memoryRunner=path.join(temp,'memory.cjs'),memoryReceipt=path.join(temp,'memory.json')
 fs.writeFileSync(memoryRunner,'const config='+JSON.stringify({bundle,data,renderer,memoryReceipt})+';('+memoryWorker.toString()+')(config)')
 const child=spawnSync(process.execPath,['--expose-gc',memoryRunner],{encoding:'utf8',timeout:60000,maxBuffer:4*1024*1024})
 assert.equal(child.status,0,child.stderr||child.stdout)
 const memory=JSON.parse(fs.readFileSync(memoryReceipt,'utf8'));assert.ok(memory.peakRssBytes<200*1024*1024,JSON.stringify(memory));rows.push({id:'A-08',status:'PASS',...memory})
 const result={status:'PASS',recorded:new Date().toISOString(),anchor:'d9da6c3',scope:'real desktop service plus real TCP HTTP; controlled native dialogs, fixed NC timestamp; no live user data',rows}
 const dest=path.join(evidence,'p46-export.json');if(fs.existsSync(dest))fs.copyFileSync(dest,dest+'.attempt-'+Date.now(),fs.constants.COPYFILE_EXCL)
 fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2))
}finally{await server?.stop();fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100})}

async function memoryWorker(config){
 const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),Module=require('node:module'),load=Module._load
 const electron={app:{getPath:()=>config.data,getAppPath:()=>path.dirname(config.bundle),on(){},whenReady:async()=>{}},safeStorage:{isEncryptionAvailable:()=>false},nativeTheme:{on(){}},BrowserWindow:{getAllWindows:()=>[]}}
 let mod;try{Module._load=function(name,...args){return name==='electron'?electron:load.call(this,name,...args)};mod=require(config.bundle)}finally{Module._load=load}
 const tokens=new mod.PhoneTokenStore(path.join(config.data,'devices.json')),paired=tokens.pair(tokens.pairing().pairingCode,'memory')
 for(const channel of mod.allowed.keys())mod.registry.set(channel,()=>null)
 const session={id:'oversized',title:'oversized',messages:[]}
 mod.chatService.listDesktopSessions=()=>[session]
 const server=new mod.PhoneServer({rendererRoot:config.renderer,tokens,settings:()=>({})})
 const blocker=http.createServer();await new Promise(done=>blocker.listen(0,'127.0.0.1',done));const port=blocker.address().port;await new Promise(done=>blocker.close(done));await server.start(port)
 const cases=[]
 try{
  for(const kind of ['raw','escaped'])for(const format of ['nc','st']){
   const chunk=(kind==='raw'?'x':'\0').repeat(1024*1024),count=kind==='raw'?65:12
   session.messages=Array.from({length:count},(_,i)=>({id:'m'+i,role:'user',status:'done',content:chunk,createdAt:1700000000000}))
   global.gc?.();const baseline=process.memoryUsage().rss
   const ticket=tokens.issueTicket(paired.device.id,'export',{scope:'all',format})
   const response=await fetch('http://127.0.0.1:'+server.port+'/api/export?ticket='+ticket.ticket),body=await response.json()
   assert.ok(response.status===400||response.status===413);assert.ok(body.reason)
   cases.push({kind,format,status:response.status,reason:body.reason,baselineRssBytes:baseline})
  }
  fs.writeFileSync(config.memoryReceipt,JSON.stringify({peakRssBytes:process.resourceUsage().maxRSS*1024,cases,fixture:'real HTTP/builder, session-list source injected with repeated existing strings; no giant fixture serialization'}))
 }finally{await server.stop()}
}