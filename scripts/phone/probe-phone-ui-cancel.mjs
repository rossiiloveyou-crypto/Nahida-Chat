#!/usr/bin/env node
/** Real source React components, actual mouse input and CDP confirm dismissal.
 * Fixture APIs never dispatch production IPC. Exit 2 = incomplete overall A05.
 * Run: node scripts/phone/probe-phone-ui-cancel.mjs */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
const require=createRequire(import.meta.url)
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p45-ui-cancel-'))
console.log('UI cancel artifact directory: '+temp)
let esbuild
try {esbuild=require('esbuild')}catch{esbuild=createRequire(require.resolve('vite'))('esbuild')}
const componentRoot=path.join(root,'src/renderer/src/features/settings/sections')
const entry=[
 ...['MemorySection','StoriesSection','QqSection','BridgeSection'].map(n=>'import {'+n+'} from '+JSON.stringify(path.join(componentRoot,n+'.tsx'))+';'),
 'import React from "react"; import {createRoot} from "react-dom/client"; import {MemoryRouter} from "react-router-dom";',
 'import '+JSON.stringify(path.join(root,'src/renderer/src/styles/tokens.css'))+';',
 'import {Sidebar} from '+JSON.stringify(path.join(root,'src/renderer/src/components/Sidebar.tsx'))+';',
 'import {useChatStore} from '+JSON.stringify(path.join(root,'src/renderer/src/features/chat/store.ts'))+';',
 'import {DEFAULT_MEMORY_SETTINGS,DEFAULT_SUMMARY_SETTINGS} from '+JSON.stringify(path.join(root,'src/shared/constants.ts'))+';',
 'const session={id:"fixture-session",title:"Fixture Session",mode:"chat",messages:[],createdAt:1,updatedAt:1};',
 'const persona={personaId:"fixture-persona",memoryCount:2,historyCount:3,isActive:false};',
 'const user={userId:"fixture-user",label:"Fixture User",personas:[persona],dbPath:"fixture-only",personaCount:1,memoryCount:2,historyCount:3};',
 'const story={storyId:"fixture-story",title:"Fixture Story",characterId:"fixture",synopsis:"fixture",worldbookDirs:[],background:"",createdAt:1,updatedAt:1};',
 'const settings={memory:DEFAULT_MEMORY_SETTINGS,summary:DEFAULT_SUMMARY_SETTINGS,bridge:{enabled:false,foldedTags:[]},appearance:{theme:"light"}};',
 'const fixtures={"settings.get":settings,"modelProfiles.list":{profiles:[],defaultProfileId:null},"memory.status":{entryCount:2,dbPath:"fixture-only",modelReady:false},"memory.users":[user],"memory.userDetail":user,"summary.status":{sessions:[]},"story.list":[story],"story.get":story,"story.profileGet":"Fixture profile","story.memoryList":[],"story.recallStatus":null,"qq.status":{host:{state:"ready"},stats:{}},"qq.processes":[{pid:424242,injected:true,connected:true}],"qq.getSettings":{commandThresholds:{},enabled:false},"qq.logs":[],"bridge.health":{stRunning:true,busy:false,config:{stRoot:"fixture",cardName:"fixture",port:18080,generateTimeoutMs:180000},orphans:[]},"bridge.override.get":{text:"",chars:0},"regex.scriptsState":{scripts:[],state:"ready"},"workspaces.list":{workspaces:[],activeWorkspaceId:null},"prompts.library":{characters:[],shared:[]},"chat.listSessions":[session]};',
 'window.__calls=[];window.__errors=[];window.addEventListener("error",e=>window.__errors.push(e.message));',
 'const api=p=>new Proxy(()=>{},{get:(_,k)=>k==="then"?undefined:api(p?p+"."+String(k):String(k)),apply:(_,t,args)=>{window.__calls.push({method:p,args});if(p.split(".").at(-1).startsWith("on"))return()=>{};if(p in fixtures)return Promise.resolve(structuredClone(fixtures[p]));return Promise.reject(Error("Unexpected fixture API: "+p));}});window.nahida=api("");',
 'useChatStore.setState({sessions:[session],activeId:session.id,ready:true});window.__store=()=>JSON.stringify(useChatStore.getState());',
 'const components={memory:MemorySection,stories:StoriesSection,qq:QqSection,bridge:BridgeSection,chat:Sidebar};const C=components[new URLSearchParams(location.search).get("component")];createRoot(document.getElementById("root")).render(<MemoryRouter><C/></MemoryRouter>);'
].join('\n')
const built=await esbuild.build({stdin:{contents:entry,resolveDir:root,loader:'tsx'},bundle:true,outfile:path.join(temp,'bundle.js'),platform:'browser',format:'iife',loader:{'.png':'dataurl','.svg':'dataurl','.jpg':'dataurl','.webp':'dataurl'},jsx:'automatic',alias:{'@shared':path.join(root,'src/shared')},nodePaths:[path.join(root,'node_modules')],metafile:true,logLevel:'silent',define:{'process.env.NODE_ENV':'"production"'}})
fs.writeFileSync(path.join(temp,'inputs.json'),JSON.stringify(Object.keys(built.metafile.inputs),null,2))
fs.writeFileSync(path.join(temp,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="bundle.css"><style>html,body{height:100%;margin:0}body{overflow:auto!important}#root{height:auto!important;min-height:100%;overflow:visible!important;scroll-behavior:auto!important}button{min-height:32px;margin:4px}input{min-height:25px}</style><div id="root"></div><script src="bundle.js"></script>')
const runner=path.join(temp,'runner.cjs'),output=path.join(temp,'result.json')
fs.writeFileSync(runner,'('+electronRun.toString()+')('+JSON.stringify({root,temp,output})+')')
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const child=spawn(require('electron'),[runner],{cwd:root,env,stdio:'inherit'})
const timer=setTimeout(()=>child.kill(),180000)
try{const exit=await new Promise((resolve,reject)=>{child.once('close',resolve);child.once('error',reject)});console.log('UI cancel evidence: '+output);const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline');if(fs.existsSync(output)){const receipt=fs.readFileSync(output);fs.writeFileSync(path.join(base,'p45-ui-cancel-'+path.basename(temp)+'.json'),receipt);fs.writeFileSync(path.join(base,'p45-ui-cancel.json'),receipt)}process.exitCode=exit??1}finally{clearTimeout(timer)}
async function electronRun(c){
 const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
 app.setPath('userData',path.join(c.temp,'userData'));app.disableHardwareAcceleration()
 const report={scope:'Actual production React components/hooks; fixture API boundary; real mouse click and real confirm CDP cancellation',checks:[],limitations:['No production HTTP/preload/IPC or disk mutation authority','memory.clear has no existing UI entry','QQ hook/button share a single UI entry']}
 const pause=ms=>new Promise(r=>setTimeout(r,ms))
 const bounded=(p,label)=>Promise.race([p,pause(7000).then(()=>{throw Error('Timeout '+label)})])
 const ev=(w,s)=>Promise.race([w.webContents.executeJavaScript('(async()=>{'+s+'})()'),pause(5000).then(()=>{throw Error('Renderer observation timeout')})])
 const wait=async(w,s)=>{for(let i=0;i<80;i++){if(await ev(w,'return !!('+s+')'))return;await pause(50)}throw Error('Timeout '+s+'; errors='+JSON.stringify(await ev(w,'return window.__errors')))}
 const selector=s=>'document.querySelector('+JSON.stringify(s)+')'
 const text=t=>'[...document.querySelectorAll("button")].find(n=>n.textContent.trim()==='+JSON.stringify(t)+')'
 const click=async(w,s)=>{await ev(w,'('+s+').scrollIntoView({block:"center",inline:"center"});return true');await pause(150);const p=await ev(w,'const n=('+s+');const r=n.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;const hit=document.elementFromPoint(x,y);return {x,y,disabled:n.disabled,hit:hit===n||n.contains(hit),hitTag:hit?.outerHTML?.slice(0,300),ancestors:[n,...(function*(a){while(a){yield a;a=a.parentElement}})(n.parentElement)].map(a=>({tag:a.tagName,cls:a.className,pointer:getComputedStyle(a).pointerEvents,visibility:getComputedStyle(a).visibility,display:getComputedStyle(a).display,inert:a.inert})),rect:{left:r.left,top:r.top,width:r.width,height:r.height}}');if(p.disabled||!p.hit)throw Error('Mouse target not hittable '+JSON.stringify(p));w.focus();w.webContents.focus();w.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});w.webContents.sendInputEvent({type:'mouseDown',x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:1});w.webContents.sendInputEvent({type:'mouseUp',x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:1});await pause(200)}
 app.on('window-all-closed',()=>{});await app.whenReady()
 const specs=[{id:'chat.deleteSession',component:'chat',node:selector('[aria-label="删除对话"]')},{id:'memory.deleteUser',component:'memory',setup:true,node:selector('[data-ui-target="按人删除"] button')},{id:'memory.deletePersona',component:'memory',setup:true,node:selector('[data-ui-target="人设表"] .btn-ghost--danger')},{id:'story.delete',component:'stories',node:selector('[data-ui-target="删除故事区"]')},{id:'qq.unload',component:'qq',node:text('卸载')},{id:'bridge.stopSt',component:'bridge',node:selector('[data-ui-target="停止 ST"]')}]
 for(const transport of ['desktop','http'])for(const spec of specs){
  console.log('UI row '+transport+' '+spec.id);const row={id:spec.id,transport,status:'FAIL'};let w
  try{
   w=new BrowserWindow({width:1280,height:860,show:true,webPreferences:{contextIsolation:false,nodeIntegration:false,backgroundThrottling:false}})
   await bounded(w.loadFile(path.join(c.temp,'index.html'),{query:{component:spec.component}}),'loadFile');console.log('loaded fixture')
   const dbg=w.webContents.debugger;dbg.attach('1.3');await bounded(dbg.sendCommand('Page.enable'),'Page.enable');console.log('debugger enabled')
   const dialogs=[],dialogErrors=[]
   dbg.on('message',(_e,method,p)=>{if(method==='Page.javascriptDialogOpening'){dialogs.push(p);dbg.sendCommand('Page.handleJavaScriptDialog',{accept:false}).catch(e=>dialogErrors.push(String(e)))}})
   // Fixture viewport positioning is recorded; no production layout claim.
   if(transport==='http')await ev(w,'window.__ncPhone={transport:"http"}')
   await wait(w,spec.setup?selector('[data-ui-target="按人列表"] button'):spec.node)
   if(spec.setup){await click(w,selector('details > summary'));await pause(500);await click(w,selector('[data-ui-target="按人列表"] button'));row.setupEvidence=await ev(w,'return {methods:window.__calls.map(x=>x.method),html:document.getElementById("root").innerHTML,scrollY:scrollY}');await wait(w,spec.node)}
   await pause(250)
   const before=await ev(w,'return {html:document.getElementById("root").innerHTML,store:window.__store(),calls:window.__calls.length}')
   fs.writeFileSync(path.join(c.temp,transport+'-'+spec.id+'-before.png'),(await bounded(w.webContents.capturePage(),'capturePage')).toPNG())
   await click(w,spec.node)
   for(let i=0;i<40&&!dialogs.length;i++)await pause(50)
   await pause(180)
   const after=await ev(w,'return {html:document.getElementById("root").innerHTML,store:window.__store(),calls:window.__calls.slice('+before.calls+'),errors:window.__errors}')
   Object.assign(row,{dialogs,dialogErrors,afterCalls:after.calls,uiUnchanged:after.html===before.html,storeUnchanged:after.store===before.store,rendererErrors:after.errors})
   assert.equal(dialogs.length,1,'exactly one real confirm dialog');assert.equal(dialogs[0].type,'confirm');assert.equal(dialogErrors.length,0,'dialog cancellation accepted');assert.ok(dialogs[0].message.trim());assert.equal(after.calls.length,0,'cancel emits zero API calls');assert.ok(row.uiUnchanged);assert.ok(row.storeUnchanged);assert.deepEqual(after.errors,[]);row.status='PASS'
  }catch(e){row.error=e.stack||String(e)}finally{if(w&&!w.isDestroyed())w.destroy();report.checks.push(row);fs.writeFileSync(c.output,JSON.stringify(report,null,2))}
 }
 report.status=report.checks.length===12&&report.checks.every(x=>x.status==='PASS')?'PASS':'FAIL';report.A05=report.checks.length===12&&report.checks.every(x=>x.status==='PASS')?'PASS existing-controls at renderer/API boundary':'INCOMPLETE existing-controls: inspect failing rows';report.memoryClear='N/A: no existing UI entry';report.artifactDirectory=c.temp;report.visualScope='Source components mounted in isolated fixture layout; no mobile layout or real HTTP/IPC assertion'
 fs.writeFileSync(c.output,JSON.stringify(report,null,2));console.log(JSON.stringify({status:report.status,checks:report.checks.map(x=>({id:x.id,transport:x.transport,status:x.status,error:x.error}))},null,2));app.exit(report.status==='PASS'?0:1)
}
