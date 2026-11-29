#!/usr/bin/env node
/** Actual sandboxed Chromium navigation downloads; no UI changes or live user data. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {loadEsbuild} from '../test/qq-test-util.mjs'
const require=createRequire(import.meta.url),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const evidence=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p35-browser-'))
let child
try{
 const data=path.join(temp,'data'),renderer=path.join(temp,'renderer'),downloads=path.join(temp,'downloads')
 fs.mkdirSync(data);fs.mkdirSync(renderer);fs.mkdirSync(downloads)
 fs.writeFileSync(path.join(data,'settings.json'),JSON.stringify({userName:'手机用户',defaultCharacterId:'fixture',memory:{enabled:false}}))
 const sessions=[0,1].map(i=>({id:'browser-'+i,title:'浏览器下载-'+i,mode:'chat',characterId:'fixture',workspaceId:null,createdAt:1700000000000,updatedAt:1700000000000,messages:[{id:'m'+i,role:'user',content:'浏览器下载正文 '+i,createdAt:1700000000000,status:'done'}]}))
 fs.writeFileSync(path.join(data,'sessions.json'),JSON.stringify(sessions))
 const source=file=>JSON.stringify(path.join(root,file).replaceAll('\\','/')),entry=path.join(temp,'main.ts'),bundle=path.join(temp,'main.cjs')
 fs.writeFileSync(entry,[['PhoneServer','src/main/features/phone/server.ts'],['PhoneTokenStore','src/main/features/phone/token.ts'],['allowed','src/main/features/phone/whitelist.generated.ts'],['registry','src/main/features/phone/registry.ts'],['settingsStore','src/main/features/settings/settingsStore.ts'],['chatService','src/main/features/chat/chatService.ts'],['transferService','src/main/features/transfer/service.ts']].map(([name,file])=>'export{'+name+'}from '+source(file)).join('\n'))
 const esbuild=loadEsbuild();await esbuild.build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'cjs',external:['electron'],alias:{'@shared':path.join(root,'src/shared')},logLevel:'silent'})
 const browser=path.join(temp,'browser.ts');fs.writeFileSync(browser,'import {createWebNahidaApi,tokenStore} from '+source('src/renderer/src/phone/nahida-web.ts')+';tokenStore.consumeHash();createWebNahidaApi()')
 await esbuild.build({entryPoints:[browser],outfile:path.join(renderer,'browser.js'),bundle:true,platform:'browser',format:'iife',alias:{'@shared':path.join(root,'src/shared')},logLevel:'silent'})
 fs.writeFileSync(path.join(renderer,'index.html'),'<!doctype html><title>P3.5 isolated download</title><script src="/browser.js"></script>')
 const receipt=path.join(temp,'receipt.json'),runner=path.join(temp,'runner.cjs')
 fs.writeFileSync(runner,'('+run.toString()+')('+JSON.stringify({root,data,renderer,downloads,bundle,receipt})+')')
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
 child=spawn(require('electron'),[runner],{cwd:root,env,stdio:['ignore','pipe','pipe']})
 let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>output=(output+b).slice(-10000))
 const timer=setTimeout(()=>child.kill(),90000),exit=await new Promise((done,fail)=>{child.once('error',fail);child.once('close',done)});clearTimeout(timer)
 assert.ok(fs.existsSync(receipt),'Electron receipt missing, exit '+exit+' '+output)
 const result=JSON.parse(fs.readFileSync(receipt,'utf8')),dest=path.join(evidence,'p35-browser.json')
 if(fs.existsSync(dest))fs.copyFileSync(dest,dest+'.attempt-'+Date.now(),fs.constants.COPYFILE_EXCL)
 fs.writeFileSync(dest,JSON.stringify({...result,exit},null,2)+'\n');console.log(JSON.stringify(result,null,2));process.exitCode=exit===0&&result.status==='PASS'?0:1
}finally{if(child?.exitCode===null)child.kill();fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150})}
async function run(config){
 const {app,BrowserWindow,dialog}=require('electron'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
 app.setPath('userData',config.data);app.setAppPath(config.root)
 let server,phone;const rows=[]
 try{
  await app.whenReady();const mod=require(config.bundle);mod.chatService.listSessions()
  const tokens=new mod.PhoneTokenStore(path.join(config.data,'devices.json')),paired=tokens.pair(tokens.pairing().pairingCode,'Chromium')
  for(const channel of mod.allowed.keys())mod.registry.set(channel,()=>null)
  server=new mod.PhoneServer({rendererRoot:config.renderer,tokens,settings:()=>mod.settingsStore.get()})
  const blocker=http.createServer();await new Promise(done=>blocker.listen(0,'127.0.0.1',done));const port=blocker.address().port;await new Promise(done=>blocker.close(done));await server.start(port)
  const base='http://127.0.0.1:'+server.port
  phone=new BrowserWindow({show:false,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,partition:'p35-isolated'}})
  await phone.loadURL(base+'/#t='+paired.token)
  const evaluate=body=>phone.webContents.executeJavaScript('(async()=>{'+body+'})()')
  assert.equal(await evaluate('return typeof window.__ncPhone?.downloadExport'),'function')
  const storage=()=>evaluate('return {local:{...localStorage},session:{...sessionStorage},hash:location.hash}')
  const before=await storage();assert.deepEqual(Object.keys(before.session),['nc.phone.token']);assert.deepEqual(before.local,{})
  for(const request of [{scope:'current',format:'nc',sessionId:'browser-0'},{scope:'current',format:'st',sessionId:'browser-0'},{scope:'all',format:'nc'},{scope:'all',format:'st'}]){
   let eventCount=0
   const received=new Promise((done,fail)=>{
    const timer=setTimeout(()=>{phone.webContents.session.off('will-download',listener);fail(Error('Download timeout'))},15000)
    function listener(_event,item,webContents){
     if(webContents.id!==phone.webContents.id)return
     eventCount++;const file=path.join(config.downloads,item.getFilename());item.setSavePath(file)
     item.once('done',(_event,state)=>{clearTimeout(timer);phone.webContents.session.off('will-download',listener);state==='completed'?done({file,name:item.getFilename(),mime:item.getMimeType(),url:item.getURL(),totalBytes:item.getTotalBytes()}):fail(Error('Download '+state))})
    }
    phone.webContents.session.on('will-download',listener)
   })
   await evaluate('return window.__ncPhone.downloadExport('+JSON.stringify(request)+')')
   const downloaded=await received;assert.equal(eventCount,1);assert.ok(fs.existsSync(downloaded.file));assert.ok(downloaded.totalBytes>0)
   assert.equal(downloaded.mime,request.scope==='all'&&request.format==='st'?'application/zip':request.format==='nc'?'application/json':'application/x-ndjson')
   assert.deepEqual(await storage(),before)
   const ticket=new URL(downloaded.url).searchParams.get('ticket');assert.equal((await fetch(downloaded.url)).status,401)
   assert.ok(ticket&&!downloaded.url.includes(paired.token))
   rows.push({request,status:'PASS',downloadCount:eventCount,name:downloaded.name,mime:downloaded.mime,bytes:downloaded.totalBytes,sha256:createHash('sha256').update(fs.readFileSync(downloaded.file)).digest('hex'),replayStatus:401,storageUnchanged:true})
  }
  // Exercise the real desktop API in an actual Electron process; capture the native
  // dialog options while choosing only the isolated destination, never a user path.
  const nativeSave=dialog.showSaveDialog;let called=0
  try{
   dialog.showSaveDialog=async options=>{called++;return{canceled:false,filePath:path.join(config.downloads,'desktop-real.jsonl')}}
   const desktop=await mod.transferService.export({scope:'current',format:'st',sessionId:'browser-0'})
   assert.equal(called,1);assert.equal(desktop.ok,true);assert.ok(fs.existsSync(path.join(config.downloads,desktop.fileNames[0])))
   rows.push({id:'desktop-real-Electron',status:'PASS',realMainService:true,dialog:'controlled destination; native dialog interaction not claimed'})
  }finally{dialog.showSaveDialog=nativeSave}
  const after=await storage();fs.writeFileSync(config.receipt,JSON.stringify({status:'PASS',rows,storage:{local:after.local,sessionKeys:Object.keys(after.session),hasContent:JSON.stringify(after).includes('浏览器下载正文')},isolation:phone.webContents.getLastWebPreferences().sandbox,nodeIntegration:phone.webContents.getLastWebPreferences().nodeIntegration,scope:'actual Chromium will-download and completed DownloadItem, four navigation downloads; isolated data/session and download directory'}))
 }catch(error){fs.writeFileSync(config.receipt,JSON.stringify({status:'FAIL',error:String(error.stack??error),rows}));app.exitCode=1}
 finally{phone?.destroy();await server?.stop();app.exit(app.exitCode??0)}
}
