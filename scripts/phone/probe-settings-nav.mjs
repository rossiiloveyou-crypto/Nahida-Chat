#!/usr/bin/env node
/** P4.2 real preload desktop and paired HTTP/shim Chromium; isolated userData. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p42-')),receipt=path.join(temp,'receipt.json')
const ts=require('typescript'),navFile=path.join(root,'src/renderer/src/features/settings/nav.ts'),ast=ts.createSourceFile(navFile,fs.readFileSync(navFile,'utf8'),ts.ScriptTarget.Latest,true)
let nav=[]
function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(ast)==='SETTINGS_NAV')nav=node.initializer.elements.map(item=>Object.fromEntries(item.properties.filter(p=>ts.isPropertyAssignment(p)&&['id','label'].includes(p.name.getText(ast))).map(p=>[p.name.getText(ast),p.initializer.text])));ts.forEachChild(node,visit)}
visit(ast);if(!nav.length)throw Error('Empty navigation inventory')
const runner=path.join(temp,'runner.cjs'),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
fs.writeFileSync(runner,'('+run.toString()+')('+JSON.stringify({root,base,temp,receipt,nav})+')')
let child
try{
 child=spawn(require('electron'),[runner],{cwd:root,env,stdio:['ignore','pipe','pipe']});let output=''
 for(const s of [child.stdout,child.stderr])s.on('data',b=>output=(output+b).slice(-12000))
 const timer=setTimeout(()=>child.kill(),480000),exit=await new Promise((r,j)=>{child.once('error',j);child.once('close',r)});clearTimeout(timer)
 if(!fs.existsSync(receipt))throw Error('No receipt '+output)
 const result=JSON.parse(fs.readFileSync(receipt,'utf8')),dest=path.join(base,'p42-navigation.json')
 if(fs.existsSync(dest))fs.copyFileSync(dest,dest+'.attempt-'+Date.now())
 fs.writeFileSync(dest,JSON.stringify({...result,exit},null,2)+'\n')
 console.log(JSON.stringify({status:result.status,exit,checks:result.checks.map(r=>({id:r.id,status:r.status})),errors:result.errors},null,2));process.exitCode=result.status==='PASS'&&exit===0?0:1
}finally{if(child&&child.exitCode===null)child.kill();fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150})}
async function run(c){
 const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
 const userData=path.join(c.temp,'userData');fs.mkdirSync(userData);fs.writeFileSync(path.join(userData,'settings.json'),JSON.stringify({appearance:{theme:'dark'},provider:'mock',memory:{enabled:false,autoExtract:false},bridge:{enabled:false}}))
 app.setPath('userData',userData);app.setAppPath(c.root);app.disableHardwareAcceleration();app.commandLine.appendSwitch('force-device-scale-factor','1');app.commandLine.appendSwitch('disable-renderer-backgrounding');app.commandLine.appendSwitch('disable-background-timer-throttling')
 const checks=[],errors=[],screenshots=[],desktop=[],headings={},pageErrors=[];let win,phone
 const sha=b=>createHash('sha256').update(b).digest('hex'),pause=ms=>new Promise(r=>setTimeout(r,ms))
 const ev=(w,s)=>w.webContents.executeJavaScript('(async()=>{'+s+'})()')
 const wait=async(w,s)=>{for(let n=0;n<200;n++){if(await ev(w,'return !!('+s+')'))return;await pause(40)}throw Error('Timeout '+s)}
 const settle=async w=>{await ev(w,'await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await pause(200)}
 const check=async(id,fn)=>{const data=await fn();checks.push({id,status:'PASS',...data});fs.writeFileSync(path.join(c.base,'p42-progress.json'),JSON.stringify({id,at:new Date().toISOString()}))}
 const snap=async(theme,item,variant)=>{
  const build=variant.startsWith('before')?path.join(c.base,'p42-build-before'):path.join(c.root,'out')
  await win.loadFile(path.join(build,'renderer/index.html'),{hash:'/settings/appearance'});await wait(win,'document.querySelector(".theme-option")');await settle(win)
  await ev(win,'document.querySelector('+JSON.stringify('[data-ui-target="主题-'+(theme==='dark'?'深色':'浅色')+'"]')+').click()')
  await wait(win,'(document.documentElement.dataset.theme||"light")==='+JSON.stringify(theme))
  await ev(win,'location.hash='+JSON.stringify('/settings/'+item.id));await wait(win,'document.querySelector(".settings-page h1")');await pause(700);await settle(win)
  const state=await ev(win,'document.activeElement?.blur();document.querySelector(".settings-nav").scrollTo(0,0);document.querySelector(".settings-page").scrollTo(0,0);const st=document.createElement("style");st.textContent="*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";document.head.append(st);return {theme:document.documentElement.dataset.theme||"light",heading:document.querySelector(".settings-page h1").textContent,barDisplay:document.querySelector(".settings-section-bar")?getComputedStyle(document.querySelector(".settings-section-bar")).display:null,geometry:[...document.querySelectorAll(".app-main,.settings-page,.settings-page__inner,.sidebar--settings")].map(n=>n.getBoundingClientRect().toJSON())}')
  assert.equal(state.theme,theme);if(variant==='after')assert.equal(state.barDisplay,'none');headings[item.id]=state.heading
  win.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});await pause(200)
  let image,previous='',stable=0;for(let n=0;n<16;n++){image=await win.webContents.capturePage();const h=sha(image.toBitmap());stable=h===previous?stable+1:1;previous=h;if(stable>=3)break;await pause(150)}
  assert.ok(stable>=3,'Unstable '+theme+item.id);const png=image.toPNG(),file='p42-desktop-'+theme+'-'+item.id+'-'+variant+'.png';fs.writeFileSync(path.join(c.base,file),png);return {sha256:sha(png),file,state}
 }
 const cdp=(name,args)=>phone.webContents.debugger.sendCommand(name,args)
 const click=async item=>{
  const selector='.settings-section-bar [data-ui-target="设置分区：'+item.label+'"]'
  await ev(phone,'document.querySelector('+JSON.stringify(selector)+').scrollIntoView({inline:"center",block:"nearest"})');await settle(phone)
  const point=await ev(phone,'const n=document.querySelector('+JSON.stringify(selector)+'),r=n.getBoundingClientRect();if(!n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error("Occluded chip");return {x:r.x+r.width/2,y:r.y+r.height/2}')
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,radiusX:2,radiusY:2}]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await wait(phone,'location.hash==='+JSON.stringify('#/settings/'+item.id));await settle(phone)
 }
 const metrics=()=>ev(phone,'const bar=document.querySelector(".settings-section-bar"),b=bar.getBoundingClientRect(),a=bar.querySelector("[aria-current=page]"),r=a.getBoundingClientRect(),s=document.querySelector(".sidebar--settings");return {width:innerWidth,docWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth,barWidth:bar.clientWidth,scrollWidth:bar.scrollWidth,scrollLeft:bar.scrollLeft,sidebar:{display:getComputedStyle(s).display,rect:s.getBoundingClientRect().toJSON()},active:{left:r.left,right:r.right,top:r.top,bottom:r.bottom},bar:b.toJSON(),targets:[...bar.querySelectorAll("button")].map(n=>({label:n.textContent.trim(),active:n.classList.contains("is-active"),current:n.getAttribute("aria-current"),rect:n.getBoundingClientRect().toJSON()}))}')
 const snapshot=async name=>{
  await ev(phone,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))');await settle(phone)
  const locators=await ev(phone,'return [...document.querySelectorAll("[data-ui-target],[data-ui-region]")].map(n=>({label:n.dataset.uiTarget||n.dataset.uiRegion,rect:n.getBoundingClientRect().toJSON()})).filter(n=>n.rect.width&&n.rect.height&&n.rect.right>0&&n.rect.left<innerWidth&&n.rect.bottom>0&&n.rect.top<innerHeight)')
  const shot=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false}),bytes=Buffer.from(shot.data,'base64'),file=name+'-grid.png';fs.writeFileSync(path.join(c.base,file),bytes)
  const m=await metrics();assert.ok(m.targets.every(n=>n.rect.height>=44));assert.ok(m.docWidth<=m.clientWidth);assert.equal(sha(fs.readFileSync(path.join(c.base,file))),sha(bytes))
  await ev(phone,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))');await settle(phone)
  const clean=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false}),cleanBytes=Buffer.from(clean.data,'base64'),cleanFile=name+'-clean.png';fs.writeFileSync(path.join(c.base,cleanFile),cleanBytes)
  screenshots.push({file,sha256:sha(bytes),cleanFile,cleanSha256:sha(cleanBytes),locators,gate:'PASS P4.9 grid hash/controls/bounds'});console.log('PASS P4.9 grid hash/controls/bounds '+name)
 }
 try{
  await app.whenReady();require(path.join(c.root,'out/main/index.js'));await pause(1400);win=BrowserWindow.getAllWindows()[0];assert.ok(win);win.setContentSize(1280,860);win.showInactive();win.webContents.setBackgroundThrottling(false)
  try { await check('A-04',async()=>{
   for(const theme of ['dark','light'])for(const item of c.nav){const beforeControl=await snap(theme,item,'before-control'),before=await snap(theme,item,'before'),after=await snap(theme,item,'after'),afterControl=await snap(theme,item,'after-control');const row={theme,id:item.id,before:before.file,after:after.file,beforeSha256:before.sha256,afterSha256:after.sha256,sameGeometry:JSON.stringify(before.state.geometry)===JSON.stringify(after.state.geometry),sameBytes:before.sha256===after.sha256,actualTheme:after.state.theme,aaEqual:beforeControl.sha256===before.sha256,bbEqual:afterControl.sha256===after.sha256};desktop.push(row);assert.ok(row.sameGeometry&&row.sameBytes&&row.aaEqual&&row.bbEqual,JSON.stringify(row))}
   return {routes:desktop.length,allPngHashesEqual:true,themes:['light','dark']}
  }) } catch(e) { errors.push(e.stack) }
  // Collect functional evidence independently; desktop FAIL remains a failed gate.
  for(const item of c.nav){await ev(win,'location.hash='+JSON.stringify('/settings/'+item.id));await pause(250);headings[item.id]=await ev(win,'return document.querySelector(".settings-page h1")?.textContent')}
  const enabled=await ev(win,'return await window.nahida.phone.control({action:"enable"})');assert.ok(enabled.enabled);const base='http://127.0.0.1:'+enabled.port+'/'
  const paired=await(await fetch(base+'api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:enabled.pairingCode,name:'P4.2 navigation probe'})})).json();assert.ok(paired.token)
  phone=new BrowserWindow({show:false,width:390,height:844,useContentSize:true,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
  phone.webContents.on('console-message',(_e,level,message)=>{if(level===3)pageErrors.push(message)})
  await phone.loadURL(base+'#t='+paired.token);phone.webContents.debugger.attach('1.3');await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await cdp('Emulation.setTouchEmulationEnabled',{enabled:true})
  await ev(phone,'location.hash="/settings/models"');await wait(phone,'document.querySelector(".settings-section-bar")');await settle(phone)
  await check('A-01',async()=>{const m=await metrics();assert.deepEqual(m.targets.map(n=>n.label),c.nav.map(n=>n.label));assert.ok(m.scrollWidth>m.barWidth);assert.ok(m.docWidth<=m.clientWidth);return m})
  await check('A-02',async()=>{const routes=[];for(const item of c.nav){await click(item);const state=await ev(phone,'return {hash:location.hash,heading:document.querySelector(".settings-page h1")?.textContent,active:[...document.querySelectorAll(".settings-section-bar .is-active")].map(n=>n.textContent.trim())}');assert.equal(state.heading,headings[item.id]);assert.deepEqual(state.active,[item.label]);routes.push({id:item.id,...state})}return {routes,realTouchInput:true,headingsSource:'production desktop section h1'}})
  await check('A-03',async()=>{const m=await metrics();assert.equal(m.sidebar.display,'none');assert.equal(m.sidebar.rect.width,0);assert.equal(m.sidebar.rect.height,0);return {sidebar:m.sidebar}})
  await check('A-05',async()=>{const m=await metrics();assert.ok(m.targets.every(n=>n.rect.height>=44));return {targets:m.targets.map(n=>({label:n.label,height:n.rect.height,width:n.rect.width}))}})
  await snapshot('p42-390-phone')
  await check('F-03-deep-link',async()=>{await phone.loadURL(base+'#/settings/phone');await wait(phone,'document.querySelector(".settings-section-bar [aria-current=page]")');await settle(phone);const m=await metrics();assert.ok(m.scrollLeft>0);assert.ok(m.active.left>=m.bar.left&&m.active.right<=m.bar.right);return m})
  await check('breakpoints',async()=>{const rows=[];for(const width of [320,720,721,390]){await cdp('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:true});await settle(phone);const state=await ev(phone,'return {width:innerWidth,bar:getComputedStyle(document.querySelector(".settings-section-bar")).display,sidebar:getComputedStyle(document.querySelector(".sidebar--settings")).display,docWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth}');assert.equal(state.bar,width<=720?'flex':'none');if(width<=720){assert.equal(state.sidebar,'none');assert.ok(state.docWidth<=state.clientWidth)}rows.push(state)}return {rows}})
  await click(c.nav[0]);await snapshot('p42-390-models');await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});await settle(phone);await snapshot('p42-320-models')
 }catch(e){errors.push(e.stack)}finally{
  if(win&&!win.isDestroyed())try{await ev(win,'return await window.nahida.phone.control({action:"disable"})')}catch(e){errors.push(String(e))}
  const status=errors.length||checks.length!==7?'FAIL':'PASS';fs.writeFileSync(c.receipt,JSON.stringify({status,checks,desktop,screenshots,errors,pageErrors,nav:c.nav,at:new Date().toISOString(),method:'isolated production desktop preload plus paired HTTP/shim; real CDP touch; strict full PNG byte hashes'},null,2));app.exit(status==='PASS'?0:1)
 }
}
