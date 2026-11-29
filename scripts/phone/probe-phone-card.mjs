#!/usr/bin/env node
/** P4.1: real production React, preload IPC, PhoneService and HTTP pairing; isolated userData. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const evidence = path.resolve(root, '../DOC/agent--ST桥接重构/task-手机连接/baseline')
const prefix = process.argv.includes('--p44') ? 'p44' : 'p41'
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-phone-p41-'))
const receipt = path.join(temp, 'result.json'), userData = path.join(temp, 'userData')
const esbuild = require(path.join(root, 'node_modules/.pnpm', fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('esbuild@')), 'node_modules/esbuild'))
let child
try {
  fs.mkdirSync(userData)
  fs.mkdirSync(evidence, { recursive: true })
  const source = f => JSON.stringify(path.join(root, f).replaceAll('\\', '/'))
  const entry = path.join(temp, 'entry.ts'), bundle = path.join(temp, 'server.cjs')
  fs.writeFileSync(entry, [
    ['registerIpcHandlers', 'src/main/ipc/index.ts'], ['phoneService', 'src/main/features/phone/service.ts'],
    ['settingsStore', 'src/main/features/settings/settingsStore.ts']
  ].map(([names, file]) => 'export { ' + names + ' } from ' + source(file)).join('\n'))
  await esbuild.build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'cjs',external:['electron'],alias:{'@shared':path.join(root,'src/shared')},define:{__dirname:JSON.stringify(path.join(root,'out/main'))},logLevel:'silent'})
  const runner=path.join(temp,'runner.cjs')
  fs.writeFileSync(runner,'const config = '+JSON.stringify({root,evidence,userData,receipt,bundle,prefix})+';\n('+run.toString()+')(config)')
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
  child=spawn(require('electron'),[runner],{cwd:root,env,stdio:['ignore','pipe','pipe']})
  let output='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{output=(output+b).slice(-12000)})
  const timer=setTimeout(()=>child.kill(),180000)
  const exit=await new Promise((done,fail)=>{child.once('error',fail);child.once('close',done)});clearTimeout(timer)
  assert.ok(fs.existsSync(receipt),'Missing receipt: '+exit+' '+output)
  const result=JSON.parse(fs.readFileSync(receipt,'utf8'))
  const dest=path.join(evidence,prefix+'-card.json')
  if(fs.existsSync(dest))fs.copyFileSync(dest,dest+'.attempt-'+Date.now(),fs.constants.COPYFILE_EXCL)
  const {createHash}=await import('node:crypto');const sourceHashes=Object.fromEntries(['src/shared/phone.ts','src/main/features/phone/service.ts','src/renderer/src/features/settings/sections/PhoneSection.tsx','scripts/phone/probe-phone-card.mjs','out/renderer/index.html','out/preload/index.js'].map(f=>[f,createHash('sha256').update(fs.readFileSync(path.join(root,f))).digest('hex')]));
  fs.writeFileSync(dest,JSON.stringify({...result,exit,sourceHashes},null,2)+'\n')
  console.log(JSON.stringify({...result,screenshots:result.screenshots?.map(s=>s.file)},null,2))
  process.exitCode=result.status==='PASS'&&exit===0?0:1
} finally {
  if(child&&child.exitCode===null)child.kill()
  fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150})
}

async function run(config) {
 const {app,BrowserWindow,ipcMain,clipboard}=require('electron')
 const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
 app.setPath('userData',config.userData);app.setAppPath(config.root)
 app.disableHardwareAcceleration();app.commandLine.appendSwitch('force-device-scale-factor','1')
 const checks=[],screenshots=[],dialogs=[],errors=[];let win,service,current='setup',accept=true
 const evaluate=body=>win.webContents.executeJavaScript('(async()=>{'+body+'})()')
 const pause=ms=>new Promise(r=>setTimeout(r,ms))
 const wait=async expr=>{const until=Date.now()+14000;while(Date.now()<until){if(await evaluate('return !!('+expr+')'))return;await pause(40)}throw Error('Timeout: '+expr)}
 const target=name=>'[data-ui-target="'+name+'"]'
 const click=async selector=>{
   await evaluate('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})')
   const point=await evaluate('const r=document.querySelector('+JSON.stringify(selector)+').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}')
   await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point})
   await win.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point})
 }
 const progress=stage=>{current=stage;console.log('P41 '+stage);fs.writeFileSync(path.join(config.evidence,config.prefix+'-progress.json'),JSON.stringify({stage,time:new Date().toISOString()}))};
 const check=async(id,fn)=>{progress(id);try{checks.push({id,status:'PASS',...await fn()})}catch(e){checks.push({id,status:'FAIL',error:e.stack});throw e}}
 const snap=async name=>{
   await evaluate('await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   const image=await win.webContents.capturePage(),bytes=image.toPNG(),file=path.join(config.evidence,name.replace(/^p41-/,config.prefix+'-')+'.png');fs.writeFileSync(file,bytes)
   const geometry=await evaluate('return [...document.querySelectorAll("[data-ui-target]")].map(e=>({label:e.dataset.uiTarget,...e.getBoundingClientRect().toJSON()}))')
   screenshots.push({file,size:image.getSize(),sha256:createHash('sha256').update(bytes).digest('hex'),geometry})
 }
 const gridSnap=async name=>{
   await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"g",ctrlKey:true,shiftKey:true,bubbles:true}))');
   await wait('document.querySelector(".ui-grid") && document.documentElement.dataset.uiReady==="/settings/phone"');
   await pause(160);await snap(name);
   await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"g",ctrlKey:true,shiftKey:true,bubbles:true}))');await wait('!document.querySelector(".ui-grid")');
 };
 const watchdog=setTimeout(()=>{fs.writeFileSync(config.receipt,JSON.stringify({status:'FAIL',current,checks,errors:['deadline'],screenshots}));app.exit(1)},150000)
 try{
   progress('app-ready');await app.whenReady();progress('register-ipc');const mod=require(config.bundle);service=mod.phoneService;mod.registerIpcHandlers()
   // A free port is selected by the OS, then persisted only in this isolated settings store.
   const net=require('node:net'),probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));mod.settingsStore.save({phone:{enabled:false,port}})
   win=new BrowserWindow({show:false,width:1280,height:860,useContentSize:true,webPreferences:{preload:path.join(config.root,'out/preload/index.js'),contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
   progress('load-file');await win.loadFile(path.join(config.root,'out/renderer/index.html'),{hash:'/settings/phone'});
   progress('attach-cdp');win.showInactive();win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Page.enable')
   win.webContents.debugger.on('message',(_event,method,params)=>{if(method==='Page.javascriptDialogOpening'){dialogs.push({type:params.type,message:params.message,accept});void win.webContents.debugger.sendCommand('Page.handleJavaScriptDialog',{accept}).catch(e=>errors.push(String(e)))}})
   progress('wait-card');await wait('document.querySelector('+JSON.stringify(target('手机访问开关')+' input')+') && !document.querySelector('+JSON.stringify(target('手机访问开关')+' input')+').disabled')
   await check('A-01',async()=>{for(const name of ['手机访问开关区','手机地址区','手机配对码区','手机设备区'])assert.equal(await evaluate('return !!document.querySelector('+JSON.stringify(target(name))+')'),true);return {blocks:4,realPreload:true,driver:'CDP Input.dispatchMouseEvent'}})
   await check('A-02',async()=>{assert.equal(service.status().enabled,false);assert.equal(await evaluate('return document.querySelector('+JSON.stringify(target('手机访问开关')+' input')+').checked'),false);assert.equal(await evaluate('return document.querySelector('+JSON.stringify(target('手机配对码'))+').textContent'),'--');assert.match(await evaluate('return document.querySelector('+JSON.stringify(target('手机地址区'))+').textContent'),/未开启/);assert.match(await evaluate('return document.querySelector('+JSON.stringify(target('手机设备区'))+').textContent'),/还没有手机连过/);await snap('p41-card-off');return {enabled:false,code:'--'}})
   await check('A-03',async()=>{await click(target('手机访问开关')+' input');await wait('document.querySelector('+JSON.stringify(target('更换手机配对码'))+')?.disabled===false');const state=service.status();assert.equal(state.enabled,true);assert.match(state.pairingCode,/^\d{6}$/);assert.equal(await evaluate('return document.querySelector('+JSON.stringify(target('手机配对码'))+').textContent'),state.pairingCode);const urls=await evaluate('return [...document.querySelectorAll('+JSON.stringify(target('手机连接地址'))+')].map(e=>e.value)');assert.deepEqual(urls,state.urls);if(urls.length){await click(target('复制手机地址'));await wait('document.querySelector("[role=status]")?.textContent.includes("地址已复制")');assert.equal(await clipboard.readText(),urls[0]);}await snap('p41-card-on');return {enabled:true,port:state.port,urlCount:urls.length,codeMatches:true,clipboard:true}})
   if(config.prefix==='p44') {
     await check('P44-A-01',async()=>{
       const os=require('node:os'),original=os.networkInterfaces;
       const states=[];
       const entry=(address,family='IPv4',internal=false)=>({address,family,internal,netmask:'255.255.255.0',mac:'00:00:00:00:00:00',cidr:null});
       try {
         for(const [name,fixture,expected] of [
           ['mixed',{lo:[entry('127.0.0.1','IPv4',true),entry('127.12.3.4'),entry('::1','IPv6')],a:[entry('192.168.1.12'),entry('192.168.1.12'),entry('localhost')],b:[entry('10.0.0.7'),entry('fe80::1','IPv6'),entry('10.9.0.1','IPv4',true)]},['192.168.1.12','10.0.0.7']],
           ['empty',{},[]],['loopback-only',{lo:[entry('127.0.0.1'),entry('127.255.255.254'),entry('::1','IPv6')]},[]]
         ]) {
           os.networkInterfaces=()=>fixture;
           const state=service.status();
           assert.deepEqual(state.urls.map(url=>new URL(url).hostname).sort(),expected.sort());
           assert.equal(state.localUrl,'http://127.0.0.1:'+state.port+'/');states.push({name,urls:state.urls,localUrl:state.localUrl});
         }
       } finally {os.networkInterfaces=original}
       const state=await evaluate('return window.nahida.phone.status()');
       for(const url of state.urls){const host=new URL(url).hostname;assert.ok(require('node:net').isIPv4(host));assert.ok(!host.startsWith('127.'))}
       return {states,realPreloadUrls:state.urls,networkRestored:os.networkInterfaces===original};
     });
     await check('P44-A-02',async()=>{const state=await evaluate('return window.nahida.phone.status()');assert.equal(state.localUrl,'http://127.0.0.1:'+state.port+'/');assert.equal((await fetch(state.localUrl)).status,200);return {enabledLocalUrl:state.localUrl,http:200,disabledCheck:'F-disable'}});
     await check('P44-A-03',async()=>{
       const state=service.status(),local=target('本机自测地址');
       assert.equal(await evaluate('return document.querySelector('+JSON.stringify(local)+').value'),state.localUrl);
       const partition=await evaluate('const row=document.querySelector('+JSON.stringify(target('本机自测行'))+');const area=document.querySelector('+JSON.stringify(target('手机地址区'))+');return {inside:area.contains(row),text:row.textContent,localCount:row.querySelectorAll("input").length,main:[...area.querySelectorAll('+JSON.stringify(target('手机连接地址'))+')].map(e=>e.value),all:[...document.querySelectorAll("input")].filter(e=>e.value.includes("127.0.0.1")).length,localStyle:{fontSize:getComputedStyle(row.querySelector("input")).fontSize,color:getComputedStyle(row.querySelector("input")).color},mainStyle:area.querySelector('+JSON.stringify(target('手机连接地址'))+')?{fontSize:getComputedStyle(area.querySelector('+JSON.stringify(target('手机连接地址'))+')).fontSize,color:getComputedStyle(area.querySelector('+JSON.stringify(target('手机连接地址'))+')).color}:null}');
       assert.ok(partition.inside);assert.match(partition.text,/仅本机自测.*手机打不开/);assert.equal(partition.all,1);assert.deepEqual(partition.main,state.urls);
       await clipboard.writeText('P44 clipboard pending');await click(target('复制本机自测地址'));for(let i=0;i<100 && await clipboard.readText()!==state.localUrl;i++)await pause(20);assert.equal(await clipboard.readText(),state.localUrl);await snap('p44-address-on');await gridSnap('p44-address-on-grid');
       return {partition,localClipboard:true};
     });
     await check('P44-A-04',async()=>{
       const state=service.status();ipcMain.removeHandler('phone:status');ipcMain.handle('phone:status',()=>({...state,urls:[]}));
       try {await wait('document.querySelector('+JSON.stringify(target('手机连接地址'))+')===null');
         assert.match(await evaluate('return document.querySelector('+JSON.stringify(target('手机地址区'))+').textContent'),/没有可用的局域网地址/);
         assert.equal(await evaluate('return document.querySelector('+JSON.stringify(target('本机自测地址'))+').value'),state.localUrl);
         await clipboard.writeText('P44 clipboard pending');await click(target('复制本机自测地址'));for(let i=0;i<100 && await clipboard.readText()!==state.localUrl;i++)await pause(20);assert.equal(await clipboard.readText(),state.localUrl);await snap('p44-address-empty');await gridSnap('p44-address-empty-grid');
       } finally {ipcMain.removeHandler('phone:status');ipcMain.handle('phone:status',()=>service.status())}
       return {emptyMainList:true,reasonVisible:true,localPreserved:true,localClipboard:true,fixture:'IPC status response only'};
     });
   }
   await check('A-04',async()=>{const before=service.status();await pause(30);await click(target('更换手机配对码'));await wait('document.querySelector('+JSON.stringify(target('手机配对码'))+').textContent!=='+JSON.stringify(before.pairingCode));const after=service.status();assert.notEqual(after.pairingCode,before.pairingCode);assert.ok(after.expiresAt>before.expiresAt);return {codeChanged:true,expiryAdvanced:true}})
   await check('A-05',async()=>{const state=service.status();const response=await fetch('http://127.0.0.1:'+state.port+'/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:state.pairingCode,name:'P41 isolated phone'})});assert.equal(response.status,200);const paired=await response.json();await wait('document.querySelector('+JSON.stringify(target('已配对手机'))+')');await snap('p41-card-device');accept=false;await click(target('撤销手机设备'));await wait('!document.querySelector('+JSON.stringify(target('撤销手机设备'))+')?.disabled');await pause(150);assert.equal(service.status().devices.length,1);assert.ok(dialogs.some(d=>d.type==='confirm'&&!d.accept&&/立即断开/.test(d.message)));accept=true;await click(target('撤销手机设备'));await wait('!document.querySelector('+JSON.stringify(target('已配对手机'))+')');assert.equal(service.status().devices.length,0);const denied=await fetch('http://127.0.0.1:'+state.port+'/api/invoke',{method:'POST',headers:{Authorization:'Bearer '+paired.token,'Content-Type':'application/json'},body:JSON.stringify({channel:'settings:get'})});assert.equal(denied.status,401);return {realHttpPairing:true,cancelPreserved:true,confirmRemoved:true,revokedBearerStatus:401,dialogs:dialogs.slice()}})
   await check('F-errors',async()=>{ipcMain.removeHandler('phone:control');ipcMain.handle('phone:control',()=>{throw Error('P41 controlled enable/disable failure')});await click(target('手机访问开关')+' input');await wait('document.querySelector("[role=alert]")?.textContent.includes("P41 controlled")');assert.equal(service.status().enabled,true);ipcMain.removeHandler('phone:control');ipcMain.handle('phone:control',(_e,c)=>service.control(c));return {controlFailureVisible:true,enabledPreserved:true}})
   await check('F-empty-expired',async()=>{const state=service.status();ipcMain.removeHandler('phone:status');ipcMain.handle('phone:status',()=>({...state,urls:[],expiresAt:Date.now()-1000}));await wait('document.querySelector('+JSON.stringify(target('手机地址区'))+').textContent.includes("没有可用")');await wait('document.querySelector('+JSON.stringify(target('配对码倒计时'))+').textContent.includes("已过期")');ipcMain.removeHandler('phone:status');ipcMain.handle('phone:status',()=>{throw Error('P41 controlled status failure')});await wait('document.querySelector("[role=alert]")?.textContent.includes("P41 controlled status")');assert.equal(await evaluate('return document.querySelector('+JSON.stringify(target('手机配对码'))+').textContent'),'--');ipcMain.removeHandler('phone:status');ipcMain.handle('phone:status',()=>service.status());await wait('!document.querySelector('+JSON.stringify(target('手机访问开关')+' input')+').disabled');return {emptyUrlsReadable:true,expiredReadable:true,statusErrorHidesStaleCode:true,recovers:true,fixture:'IPC response injection only for error/expiry/network edges'}})
   await check('F-disable',async()=>{await click(target('手机访问开关')+' input');await wait('document.querySelector('+JSON.stringify(target('手机配对码'))+').textContent==="--"');assert.equal(service.status().enabled,false);assert.equal(service.status().port,0);assert.equal(service.status().localUrl,null);assert.deepEqual(service.status().urls,[]);assert.equal(await evaluate('return document.querySelector('+JSON.stringify(target('本机自测行'))+')===null'),true);return {port:0,oldCodeHidden:true}})
 }catch(e){errors.push({stage:current,error:e.stack})}
 finally{clearTimeout(watchdog);if(service)await service.stop().catch(e=>errors.push(String(e)));if(win&&!win.isDestroyed())win.destroy();const status=errors.length||checks.some(c=>c.status==='FAIL')?'FAIL':'PASS';fs.writeFileSync(config.receipt,JSON.stringify({status,checks,screenshots,errors,isolatedUserData:true,at:new Date().toISOString()},null,2));app.exit(status==='PASS'?0:1)}
}
