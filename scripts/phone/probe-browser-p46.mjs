#!/usr/bin/env node
/** P2: real Chromium, TCP HTTP, IPC handlers and isolated disk; never live userData. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const evidence = path.resolve(root, '../DOC/agent--ST桥接重构/task-手机连接/baseline')
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-phone-p46-browser-'))
const receipt = path.join(temp, 'result.json')
const userData = path.join(temp, 'userData')
const esbuild = require(path.join(root, 'node_modules/.pnpm', fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('esbuild@')), 'node_modules/esbuild'))
let child
try {
  fs.mkdirSync(userData)
  fs.mkdirSync(evidence, { recursive: true })
  const source = file => JSON.stringify(path.join(root, file).replaceAll('\\', '/'))
  const entry = path.join(temp, 'entry.ts')
  const bundle = path.join(temp, 'server.cjs')
  fs.writeFileSync(entry, [
    'export { registerIpcHandlers } from ' + source('src/main/ipc/index.ts'),
    'export { phoneService } from ' + source('src/main/features/phone/service.ts'),
    'export { settingsStore } from ' + source('src/main/features/settings/settingsStore.ts'),
    'export { dispatch, registry } from ' + source('src/main/features/phone/registry.ts'),
    'export { IPC } from ' + source('src/shared/ipc.ts')
  ].join('\n'))
  await esbuild.build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], alias: { '@shared': path.join(root, 'src/shared') }, define: { __dirname: JSON.stringify(path.join(root, 'out/main')) }, logLevel: 'silent' })
  const runner = path.join(temp, 'runner.cjs')
  const html = path.join(temp, 'desktop.html')
  fs.writeFileSync(html, '<!doctype html><html><body>Isolated IPC witness</body></html>')
  const matrix = JSON.parse(fs.readFileSync(path.join(evidence, 'p0-channels-matrix.json'), 'utf8'))
  fs.writeFileSync(runner, 'const config = ' + JSON.stringify({ root, evidence, userData, receipt, bundle, html, matrix: matrix.channels, inspect: "a => {const c=getComputedStyle(a),r=a.getBoundingClientRect();return {tagName:a.tagName,className:a.className,text:a.textContent,rect:{x:r.x,y:r.y,width:r.width,height:r.height},computed:Object.fromEntries([\"white-space\",\"word-break\",\"overflow-wrap\",\"writing-mode\",\"letter-spacing\",\"font-family\",\"font-size\",\"display\",\"flex\",\"grid-template-columns\",\"min-width\",\"width\"].map(k=>[k,c.getPropertyValue(k)]))}}" }) + ';\n(' + run.toString() + ')(config)')
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  child = spawn(require('electron'), [runner], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output = (output + bytes).slice(-12000) })
  const timer = setTimeout(() => child.kill(), 120000)
  const exit = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done) })
  clearTimeout(timer)
  assert.ok(fs.existsSync(receipt), 'Electron exited without receipt (' + exit + ') ' + output)
  const result = JSON.parse(fs.readFileSync(receipt, 'utf8'))
  const previous = path.join(evidence, 'p46-cookie-browser.json')
  if (fs.existsSync(previous)) fs.copyFileSync(previous, previous + '.attempt-' + Date.now(), fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(path.join(evidence, 'p46-cookie-browser.json'), JSON.stringify({ ...result, exit }, null, 2) + '\n')
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = result.status === 'PASS' && exit === 0 ? 0 : 1
} finally {
  if (child && child.exitCode === null) child.kill()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
}

async function run(config) {
 const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
 app.setPath('userData',config.userData);app.setAppPath(config.root);app.commandLine.appendSwitch('force-device-scale-factor','1');
 let service;const results=[];const ev=(w,b)=>w.webContents.executeJavaScript('(async()=>{'+b+'})()');
 const wait=async(w,q)=>{for(let i=0;i<300;i++){if(await ev(w,'return !!('+q+')'))return;await new Promise(r=>setTimeout(r,40))}throw Error('Timeout '+q)};
 try{await app.whenReady();const mod=require(config.bundle);service=mod.phoneService;mod.registerIpcHandlers();
 mod.settingsStore.saveProfile({name:'P46 model layout witness',provider:'openai',baseUrl:'https://invalid.example',apiKey:'',models:['gemini-2.5-pro','claude-sonnet-4-20250514'],defaultModel:'gemini-2.5-pro',temperature:1,modelOptions:{}});
 await service.control({action:'enable'});const base='http://127.0.0.1:'+service.status().port+'/';
 const w=new BrowserWindow({show:false,width:390,height:844,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});w.setContentSize(390,844);w.webContents.setZoomFactor(1);await w.loadURL(base);await wait(w,'document.querySelector("#nc-phone-code")');
 const pair=async()=>{await ev(w,'document.querySelector("#nc-phone-code").value='+JSON.stringify(service.status().pairingCode)+';document.querySelector("form").requestSubmit()');await wait(w,'document.querySelector(".app-shell")');};await pair();
 const id=service.status().devices[0].id;assert.equal(service.status().devices.length,1);
 for(let i=0;i<5;i++){await w.loadURL(base);await wait(w,'document.querySelector(".app-shell")');assert.equal(service.status().devices.length,1)}
 const storage=await ev(w,'return {cookie:document.cookie,local:Object.entries(localStorage),session:Object.entries(sessionStorage)}');assert.equal(storage.cookie,'');assert.ok(!/[a-f0-9]{64}/.test(JSON.stringify(storage)));
 results.push({id:'A-01/A-02/A-04',status:'PASS',reloads:5,deviceCount:1,storage});
 await service.control({action:'revoke',id});await wait(w,'document.querySelector("#nc-phone-code")');await pair();assert.equal(service.status().devices.length,1);assert.equal(service.status().devices[0].id,id);results.push({id:'A-03',status:'PASS',stableDeviceId:true});
 await ev(w,'location.hash="/settings/models"');await wait(w,'document.querySelector(".model-card__copy")');

 const snapshot=await ev(w,'const inspect='+config.inspect+';return [...document.querySelectorAll(".model-card__copy strong,.model-card__copy small,.model-row__pick code")].map(el=>({element:inspect(el),ancestors:(()=>{const a=[];for(let p=el.parentElement;p;p=p.parentElement)a.push(inspect(p));return a})()}))');
 fs.writeFileSync(path.join(config.evidence,'p46-c-models-after.json'),JSON.stringify({status:'OBSERVED',viewport:{width:390,height:844},snapshot},null,2));
 fs.writeFileSync(path.join(config.evidence,'p46-c-models-after.png'),(await w.webContents.capturePage()).toPNG());
 await ev(w,'document.querySelectorAll(".model-card")[1].click()');await wait(w,'document.querySelector(".model-editor")?.textContent.includes("gemini-2.5-pro")');await new Promise(r=>setTimeout(r,200));
 await ev(w,'document.querySelector(".model-rows").scrollIntoView({block:"center",behavior:"instant"});await new Promise(r=>setTimeout(r,350))');
 const editor=await ev(w,'const inspect='+config.inspect+';return [...document.querySelectorAll(".model-row__pick code")].map(el=>({element:inspect(el),ancestors:(()=>{const a=[];for(let p=el.parentElement;p;p=p.parentElement)a.push(inspect(p));return a})()}))');
 assert.equal(await ev(w,'return innerWidth'),390);assert.equal(await ev(w,'return innerHeight'),844);assert.ok(editor.length>0);
 fs.writeFileSync(path.join(config.evidence,'p46-c-editor-measured.json'),JSON.stringify(editor,null,2));
 assert.ok(editor.every(row=>row.element.computed['white-space']==='nowrap'&&row.element.rect.width>0&&row.element.rect.height<30));
 fs.writeFileSync(path.join(config.evidence,'p46-c-editor-after.json'),JSON.stringify({status:'OBSERVED',viewport:{width:390,height:844},snapshot:editor},null,2));
 await ev(w,'const row=document.querySelector(".model-rows");for(let p=row.parentElement;p;p=p.parentElement){if(p.scrollHeight>p.clientHeight && getComputedStyle(p).overflowY!=="visible")p.scrollTop+=row.getBoundingClientRect().top-p.getBoundingClientRect().top-120;}await new Promise(r=>setTimeout(r,400))');
 fs.writeFileSync(path.join(config.evidence,'p46-c-editor-after.png'),(await w.webContents.capturePage()).toPNG());
 await service.stop();fs.writeFileSync(config.receipt,JSON.stringify({status:'PASS',results},null,2));for(const w of BrowserWindow.getAllWindows())w.destroy();app.exit(0);
 }catch(e){if(service)await service.stop().catch(()=>{});fs.writeFileSync(config.receipt,JSON.stringify({status:'FAIL',error:String(e.stack),results},null,2));for(const w of BrowserWindow.getAllWindows())w.destroy();app.exit(1)}
}
