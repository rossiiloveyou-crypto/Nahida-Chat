#!/usr/bin/env node
/** Same BrowserWindow, same userData, AA/BB negative controls and full-frame AB. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p41-visual-')),receipt=path.join(temp,'receipt.json')
const runner=path.join(temp,'runner.cjs'),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
fs.writeFileSync(runner,'('+run.toString()+')('+JSON.stringify({root,base,temp,receipt})+')')
let child
try{child=spawn(require('electron'),[runner],{cwd:root,env,stdio:['ignore','pipe','pipe']});let output='';for(const s of [child.stdout,child.stderr])s.on('data',b=>output=(output+b).slice(-10000));const timer=setTimeout(()=>child.kill(),240000);const exit=await new Promise((r,j)=>{child.once('error',j);child.once('close',r)});clearTimeout(timer);if(!fs.existsSync(receipt))throw Error('No visual receipt '+output);const result=JSON.parse(fs.readFileSync(receipt,'utf8'));fs.writeFileSync(path.join(base,'p41-desktop.json'),JSON.stringify({...result,exit},null,2)+'\n');console.log(JSON.stringify({status:result.status,exit,rows:result.rows,errors:result.errors},null,2));process.exitCode=result.status==='PASS'&&exit===0?0:1}finally{if(child&&child.exitCode===null)child.kill();fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150})}
async function run(config){
 const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
 const userData=path.join(config.temp,'userData');fs.mkdirSync(userData);app.setPath('userData',userData);app.setAppPath(config.root);app.disableHardwareAcceleration();app.commandLine.appendSwitch('force-device-scale-factor','1');app.commandLine.appendSwitch('disable-renderer-backgrounding');app.commandLine.appendSwitch('disable-background-timer-throttling')
 const rows=[],errors=[],files=[],frames=new Map();let win
 const hash=b=>createHash('sha256').update(b).digest('hex'),pause=ms=>new Promise(r=>setTimeout(r,ms))
 const evaluate=s=>win.webContents.executeJavaScript('(async()=>{'+s+'})()')
 const difference=(a,b)=>{let changed=0;for(let i=0;i<a.length;i+=4)if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3])changed++;return changed}
 const snap=async(theme,route,variant)=>{
   const build=variant.startsWith('A')?path.join(config.base,'p41-build-before'):path.join(config.root,'out')
   await win.loadFile(path.join(build,'renderer/index.html'),{hash:route})
   await pause(1000)
   await evaluate('if(!document.querySelector(".app-shell"))throw Error("No root");document.activeElement?.blur();await document.fonts.ready;const st=document.createElement("style");st.textContent="*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";document.head.append(st);document.querySelector(".settings-nav")?.scrollTo(0,0);document.querySelector(".settings-page")?.scrollTo(0,0);await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   win.webContents.sendInputEvent({type:'mouseMove',x:2,y:2});await pause(180)
   let image,previous='',stable=0;for(let n=0;n<12;n++){image=await win.webContents.capturePage();const h=hash(image.toBitmap());stable=h===previous?stable+1:1;previous=h;if(stable>=3)break;await pause(150)}
   const bytes=image.toBitmap(),name='p41-'+theme+'-'+route.replaceAll('/','_')+'-'+variant+'.png',file=path.join(config.base,name);fs.writeFileSync(file,image.toPNG());files.push({file,sha256:hash(image.toPNG()),stableFrames:stable})
   const geometry=await evaluate('return [...document.querySelectorAll(".app-main *, .sidebar__brand, .settings-back, .settings-nav__footer, .settings-nav__item")].filter(e=>e.textContent!=="手机连接局域网访问与设备配对").map(e=>({tag:e.tagName,label:e.dataset.uiTarget??e.getAttribute("aria-label")??null,rect:e.getBoundingClientRect().toJSON()}))')
   return {bytes,geometry,stable}
 }
 try{await app.whenReady();require(path.join(config.root,'out/main/index.js'));await pause(1200);win=BrowserWindow.getAllWindows()[0];if(!win)throw Error('No production window');win.setContentSize(1280,860);win.showInactive();win.webContents.setBackgroundThrottling(false)
   // Two themes and every existing settings route plus chat. Existing navigation items retain their positions.
   for(const theme of ['light','dark']){
     await evaluate('await window.nahida.settings.save({appearance:{theme:'+JSON.stringify(theme)+'}})')
     for(const route of ['/chat',...['models','prompts','stories','memory','channels','qq','tools','bridge','backup','appearance','about'].map(s=>'/settings/'+s)]){
       const shots=[];for(const variant of ['A1','A2','B1','B2'])shots.push(await snap(theme,route,variant))
       const [a1,a2,b1,b2]=shots,aa=difference(a1.bytes,a2.bytes),bb=difference(b1.bytes,b2.bytes),ab=difference(a2.bytes,b1.bytes)
       const sameGeometry=JSON.stringify(a2.geometry)===JSON.stringify(b1.geometry)
       rows.push({theme,route,aa,bb,ab,upperBound:Math.max(aa,bb),sameGeometry,stable:shots.every(s=>s.stable>=3),status:sameGeometry&&ab<=Math.max(aa,bb)&&shots.every(s=>s.stable>=3)?'PASS':'FAIL'})
     }
   }
 }catch(e){errors.push(e.stack)}finally{const status=errors.length||rows.some(r=>r.status!=='PASS')||rows.length!==24?'FAIL':'PASS';fs.writeFileSync(config.receipt,JSON.stringify({status,rows,errors,files,method:'J-18 full RGBA frame comparison; original navigation positions included; added phone navigation excluded only from geometry inventory',at:new Date().toISOString()},null,2));app.exit(status==='PASS'?0:1)}
}
