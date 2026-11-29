#!/usr/bin/env node
/** Desktop-off fixture: real chat/settings/sink, isolated userData, no live user records. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const target=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const require=createRequire(path.join(root,'package.json'))
const pnpm=path.join(root,'node_modules/.pnpm')
const esbuild=require(path.join(pnpm,fs.readdirSync(pnpm).find(n=>n.startsWith('esbuild@')),'node_modules/esbuild/lib/main.js'))
const ts=require('typescript')
const worker=process.argv.indexOf('--worker')
if(worker<0){
 const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'nc-phone-off-'))
 const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker',scratch],{cwd:root,env:process.env,encoding:'utf8'})
 if(run.stdout)process.stdout.write(run.stdout);if(run.stderr)process.stderr.write(run.stderr)
 fs.rmSync(scratch,{recursive:true,force:true,maxRetries:5,retryDelay:100})
 process.exit(run.status??1)
}
const temp=path.resolve(process.argv[worker+1])
assert.equal(path.dirname(temp),path.resolve(os.tmpdir()));assert.ok(path.basename(temp).startsWith('nc-phone-off-'))
const userData=path.join(temp,'userData');fs.mkdirSync(userData)
const source=p=>path.join(root,p).replaceAll('\\','/')
let result
try {
 fs.writeFileSync(path.join(userData,'settings.json'),JSON.stringify({provider:'mock',memory:{enabled:false,autoExtract:false},bridge:{enabled:false}}))
 const entry=path.join(temp,'entry.ts'),out=path.join(temp,'bundle.cjs')
 fs.writeFileSync(entry,[
  "export { chatService } from '"+source('src/main/features/chat/chatService.ts')+"'",
  "export { settingsStore } from '"+source('src/main/features/settings/settingsStore.ts')+"'",
  "export { WebContentsSink } from '"+source('src/main/features/chat/sink.ts')+"'",
  "export { IPC } from '"+source('src/shared/ipc.ts')+"'"
 ].join('\n'))
 await esbuild.build({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',outfile:out,external:['electron'],alias:{'@shared':path.join(root,'src/shared')},logLevel:'silent'})
 const stub=path.join(temp,'electron.cjs')
 fs.writeFileSync(stub,'module.exports={app:{getPath:k=>'+JSON.stringify(userData)+',getAppPath:()=>'+JSON.stringify(root)+',getName:()=>"Nahida Chat",getVersion:()=>"0.1.0",isPackaged:false,on:()=>{},whenReady:async()=>{}},shell:{openPath:async()=>"",openExternal:async()=>""},dialog:{showOpenDialog:async()=>({canceled:true,filePaths:[]})},BrowserWindow:{fromWebContents:()=>null,getAllWindows:()=>[]},ipcMain:{handle:()=>{},on:()=>{}},nativeTheme:{shouldUseDarkColors:false,themeSource:"system",on:()=>{}}}')
 const Module=require('node:module'),resolve=Module._resolveFilename
 let mod
 try {Module._resolveFilename=function(request,...rest){return request==='electron'?stub:resolve.call(this,request,...rest)};mod=require(out)} finally {Module._resolveFilename=resolve}
 const {chatService,settingsStore,WebContentsSink,IPC}=mod
 const before=chatService.listSessions().length
 const session=chatService.createSession({mode:'chat'})
 const sent=[],sender={isDestroyed:()=>false,send:(channel,payload)=>sent.push({channel,payload})}
 const outcome=await chatService.sendAwait({sessionId:session.id,content:'P0 desktop-off probe'},new WebContentsSink(sender))
 const history=chatService.listSessions().find(s=>s.id===session.id)
 const eventNames=[...new Set(sent.map(e=>e.channel))]
 assert.equal(outcome.status,'done');assert.ok(outcome.content.length>0)
 assert.ok(sent.some(e=>e.channel===IPC.chatDelta));assert.equal(sent.filter(e=>e.channel===IPC.chatDone).length,1)
 assert.equal(chatService.isGenerating(session.id),false)
 assert.equal(chatService.listSessions().length,before+1)
 const exposures={}
 const preload=fs.readFileSync(path.join(root,'src/preload/index.ts'),'utf8')
 const compiled=ts.transpileModule(preload,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
 const invocations=[],listeners=[]
 const ipc=require(path.join(temp,'bundle.cjs')).IPC
 const bridge=Object.fromEntries([...fs.readFileSync(path.join(root,'src/shared/bridge.ts'),'utf8').matchAll(/^  (\w+): '(bridge:[^']+)'/gm)].map(m=>[m[1],m[2]]))
 vm.runInNewContext(compiled,{exports:{},process:{argv:['--nahida-theme=dark']},require:name=>name==='electron'?{contextBridge:{exposeInMainWorld:(key,value)=>{exposures[key]=value}},ipcRenderer:{invoke:(...args)=>{invocations.push(args);return Promise.resolve(null)},on:(...args)=>listeners.push(args),off:()=>{}}}:name==='@shared/ipc'?{IPC:ipc}:name==='@shared/bridge'?{BRIDGE_IPC:bridge}:(()=>{throw new Error(name)})()})
 assert.ok(exposures.nahida)
 const countFns=o=>Object.values(o).reduce((n,v)=>n+(typeof v==='function'?1:v&&typeof v==='object'?countFns(v):0),0)
 await exposures.nahida.app.info();await exposures.nahida.chat.listSessions()
 assert.equal(invocations[0][0],IPC.appInfo);assert.equal(invocations[1][0],IPC.chatList)
 const unsub=exposures.nahida.chat.onDelta(()=>{});unsub()
 const matrix=JSON.parse(fs.readFileSync(path.join(target,'p0-channels-matrix.json'),'utf8'))
 result={schemaVersion:1,scope:'isolated-real-service-fixture; NOT a live desktop screenshot, user DB, or OS port census',recorded:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),phoneEnabled:false,phoneImplementationPresent:fs.existsSync(path.join(root,'src/main/features/phone')),fixture:{provider:settingsStore.get().provider,bridgeEnabled:settingsStore.get().bridge.enabled,memoryEnabled:settingsStore.get().memory.enabled},desktop:{apiExposed:!!exposures.nahida,apiFunctionCount:countFns(exposures.nahida),initialTheme:exposures.nahida.initialTheme,invokeProbe:invocations.map(x=>x[0]),subscriptionProbe:listeners.map(x=>x[0]),sessionCountBefore:before,sessionCountAfter:chatService.listSessions().length,historyMessages:history.messages.length,outcome:outcome.status,deltaCount:sent.filter(e=>e.channel===IPC.chatDelta).length,doneCount:sent.filter(e=>e.channel===IPC.chatDone).length,streamEventNames:eventNames,payloadShapes:Object.fromEntries(eventNames.map(name=>[name,[...new Set(sent.filter(e=>e.channel===name).map(e=>Object.keys(e.payload).sort().join(',')))]])),generationReleased:!chatService.isGenerating(session.id)},contract:{constantCount:matrix.counts.constants,invokeCount:matrix.counts.invoke,pushChannels:matrix.pushWhitelist},sourceHashes:matrix.sourceHashes,comparison:{unchangedFields:['desktop.apiFunctionCount','desktop.initialTheme','desktop.invokeProbe','desktop.subscriptionProbe','desktop.outcome','desktop.doneCount','desktop.streamEventNames','desktop.payloadShapes','desktop.generationReleased'],expectedOnChanges:['phoneEnabled:false->true','phoneImplementationPresent:false->true'],p3RequiredExtension:'Add phone client send + desktop history visibility + streamed SSE; this fixture alone does not prove live phone connectivity.'}}
 const tag=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z'),dest=path.join(target,'phone-off.'+tag+'.before.txt')
 fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify({status:'PASS',snapshot:path.basename(dest),desktop:result.desktop,phoneEnabled:result.phoneEnabled,scope:result.scope},null,2))
} finally { /* Parent process removes isolated fixture after SQLite handles close on worker exit. */ }
