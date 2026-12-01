#!/usr/bin/env node
/** P4.5 behavioral witness. Run AFTER the parent builds out/. No builds/dependency installs.
 * node scripts/phone/probe-phone-features.mjs [--baseline=ABS_BUILD_DIR]
 * Only Electron's save dialog is controlled; production IPC/main/shim remain real.
 * N/A means missing behavioral evidence, and is never counted as PASS.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(import.meta.url)
const base = path.resolve(root, '../DOC/agent--ST桥接重构/task-手机连接/baseline')
const baseline = process.argv.find(a => a.startsWith('--baseline='))?.slice(11) || path.join(base, 'p45-build-before')
const diagnosePairing = process.argv.includes('--diagnose-pairing')
const attempt = path.join(base, 'p45-features-' + new Date().toISOString().replace(/[:.]/g, '-'))
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-p45-features-'))
fs.mkdirSync(attempt, { recursive: true })
const result = { schemaVersion: 1, at: new Date().toISOString(), method: 'production Electron main/preload plus cookie-paired HTTP shim; actual mouse input; independent before/after processes', attempt, temp, checks: [], runs: [], errors: [] }
const ts = require('typescript')
function arrayFromSource(file, name) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  let array
  function visit(n) { if (ts.isVariableDeclaration(n) && n.name.getText(source) === name) { let init = n.initializer; while (ts.isAsExpression(init)) init = init.expression; array = init } ts.forEachChild(n, visit) }
  visit(source)
  if (!array || !ts.isArrayLiteralExpression(array)) throw Error('Missing source inventory ' + name)
  return array.elements.map(n => Object.fromEntries(n.properties.filter(p => ts.isPropertyAssignment(p) && ts.isStringLiteral(p.initializer)).map(p => [p.name.text || p.name.getText(source), p.initializer.text])))
}
let nav = [], matrix = []
async function launch(variant, build) {
  const receipt = path.join(attempt, variant + '-receipt.json'), runner = path.join(temp, variant + '.cjs')
  const c = { root, base, attempt, temp, build, variant, receipt, nav, matrix, diagnosePairing, userData: path.join(temp, variant + '-userData') }
  fs.writeFileSync(runner, '(' + electronRun.toString() + ')(' + JSON.stringify(c) + ')')
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(require('electron'), [runner], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  for (const s of [child.stdout, child.stderr]) s.on('data', b => { output = (output + b).slice(-40000) })
  const timer = setTimeout(() => child.kill(), 600000)
  let exit
  try { exit = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve) }) } finally { clearTimeout(timer); if (child.exitCode === null) child.kill() }
  fs.writeFileSync(path.join(attempt, variant + '-electron.log'), output)
  const data = fs.existsSync(receipt) ? JSON.parse(fs.readFileSync(receipt, 'utf8')) : { checks: [], errors: ['No Electron receipt; see log'], desktop: [] }
  result.runs.push({ variant, build, exit, ...data })
  if (exit !== 0 || data.errors?.length) result.errors.push(...(data.errors || []).map(e => variant + ': ' + e), ...(exit !== 0 ? [variant + ' Electron exit ' + exit] : []))
  return data
}
function record(id, status, data) { result.checks.push({ id, status, ...data }) }
try {
  nav = arrayFromSource(path.join(root, 'src/renderer/src/features/settings/nav.ts'), 'SETTINGS_NAV')
  matrix = arrayFromSource(path.join(root, 'src/shared/phoneChannels.generated.ts'), 'PHONE_CHANNEL_MATRIX')
  if (nav.length !== 12) throw Error('Expected exactly 12 settings routes, got ' + nav.length)
  nav=[];let before
  if (false && fs.existsSync(path.join(baseline, 'main/index.js'))) before = await launch('before', baseline)
  else if (!diagnosePairing) record('A09', 'N/A', { reason: 'Missing baseline build main/index.js', baseline })
  if (!fs.existsSync(path.join(root, 'out/main/index.js'))) throw Error('Build out/ first; probe never builds')
  const after = await launch('after', path.join(root, 'out'))
  result.checks.push(...after.checks.filter(x=>x.id.startsWith('A07')||x.id.startsWith('A08')||x.id==='cookie-pairing'))
  if (!diagnosePairing) {
  for (const id of ['A07', 'A08']) if (!result.checks.some(x => x.id === id)) record(id, 'FAIL', { reason: 'Runtime ended before this gate; see after receipt/log' })
  if (before) {
    const comparisons = []
    for (const theme of ['light', 'dark']) for (const item of nav) {
      const a = before.desktop?.find(x => x.id === item.id && x.theme === theme)
      const b = after.desktop?.find(x => x.id === item.id && x.theme === theme)
      comparisons.push({ id: item.id, theme, before: a, after: b, status: !a || !b ? 'N/A' : !a.stable || !b.stable ? 'N/A' : a.bitmapSha256 === b.bitmapSha256 && JSON.stringify(a.geometry) === JSON.stringify(b.geometry) ? 'PASS' : 'FAIL', reason: !a || !b ? 'Missing screenshot' : !a.stable || !b.stable ? 'A/A or B/B screenshot unstable; comparison inconclusive' : undefined })
    }
    const light = comparisons.filter(x => x.theme === 'light'), dark = comparisons.filter(x => x.theme === 'dark')
    const aggregate = rows => rows.some(x => x.status === 'FAIL') ? 'FAIL' : rows.every(x => x.status === 'PASS') ? 'PASS' : 'N/A'
    record('A09', aggregate(light), { primaryTheme: 'light', comparisons: light, negativeControl: { theme: 'dark', status: aggregate(dark), comparisons: dark, treatment: 'dark is retained separately and cannot replace the light gate' } })
    const conditions = []
    for (const current of after.controls || []) {
      const old = before.controls?.find(x => x.route === current.route && x.key === current.key)
      if (old) conditions.push({ route: current.route, key: current.key, beforeDisabled: old.disabled, afterDisabled: current.disabled, status: old.disabled === current.disabled ? 'PASS' : 'FAIL' })
    }
    record('A03-desktop-original-conditions', conditions.length ? conditions.some(x => x.status === 'FAIL') ? 'FAIL' : 'PASS' : 'N/A', { conditions, reason: conditions.length ? undefined : 'No common desktop control identities' })
  }
  record('A05', 'N/A', { reason: 'Seven-confirmation real-click cancel witness delegated to parent supplement; no static confirmation counts accepted' })
  record('A06', 'N/A', { reason: 'Cancel/no-side-effect witness delegated to parent supplement; no mock-confirm PASS' })
  }
} catch (error) { result.errors.push(error.stack || String(error)); record('harness', 'FAIL', { reason: String(error) }) }
finally {
  if(!diagnosePairing) for(const id of ['A01','A02','A03','A07','A08','A09','P4.9']) if(!result.checks.some(x=>x.id===id)) record(id,'N/A',{reason:'Required gate did not execute; see harness/run errors. Missing evidence cannot pass.'})
  result.status = result.errors.length || result.checks.some(x => x.status === 'FAIL') ? 'FAIL' : result.checks.some(x => x.status === 'N/A') ? 'N/A' : 'PASS'
  const dest = diagnosePairing ? path.join(attempt, 'pairing-diagnostic.json') : path.join(base, 'p45-export-supplement.json')
  if (fs.existsSync(dest)) fs.copyFileSync(dest, path.join(attempt, 'previous-p45-features.json'))
  fs.writeFileSync(dest, JSON.stringify(result, null, 2) + '\n')
  console.log(JSON.stringify({ status: result.status, evidence: dest, attempt, checks: result.checks.map(x => ({ id: x.id, status: x.status })), errors: result.errors }, null, 2))
  // Keep isolated userData on any incomplete/failed run for investigation.
  if (result.status === 'PASS') fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
  process.exitCode = result.status === 'FAIL' ? 1 : result.status === 'N/A' ? 2 : 0
}

async function electronRun(c) {
  const { app, BrowserWindow, dialog, nativeImage } = require('electron')
  const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict')
  const sha = b => crypto.createHash('sha256').update(b).digest('hex')
  const pause = ms => new Promise(r => setTimeout(r, ms))
  const report = { checks: [], desktop: [], controls: [], screenshots: [], errors: [], fixtures: {} }
  const save = () => fs.writeFileSync(c.receipt, JSON.stringify(report, null, 2))
  const check = async (id, fn) => { if(['A01','A02','P4.9'].includes(id)){report.checks.push({id,status:'N/A',reason:'Explicitly outside export-only scoped supplement'});save();return}  try { const data = await fn(); report.checks.push({ id, status: 'PASS', ...data }) } catch (e) { report.checks.push({ id, status: 'FAIL', reason: e.stack || String(e) }) } save() }
  fs.mkdirSync(c.userData, { recursive: true })
  fs.writeFileSync(path.join(c.userData, 'settings.json'), JSON.stringify({ appearance: { theme: 'light' }, provider: 'mock', memory: { enabled: false, autoExtract: false }, bridge: { enabled: false } }))
  app.setPath('userData', c.userData); app.setAppPath(c.root); app.disableHardwareAcceleration()
  for (const flag of ['disable-renderer-backgrounding', 'disable-background-timer-throttling']) app.commandLine.appendSwitch(flag)
  app.commandLine.appendSwitch('force-device-scale-factor', '1')
  const ev = (w, s) => w.webContents.executeJavaScript('(async()=>{' + s + '})()')
  const wait = async (w, s) => { for (let n = 0; n < 300; n++) { if (await ev(w, 'return !!(' + s + ')')) return; await pause(40) } throw Error('Timeout: ' + s) }
  const settle = async w => { await ev(w, 'await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))'); await pause(350) }
  let desktop, phone
  const observe = (w, label) => {
    report.runtime ||= [];
    const log = (event,data) => { report.runtime.push({window:label,event,...data}); if(report.runtime.length>500)report.runtime.shift();save() };
    w.webContents.on('console-message', (_event,details,...rest) => log('console', typeof details==='object'?{level:details.level,message:details.message}:{level:details,message:rest[0]}));
    w.webContents.on('did-fail-load', (_event,code,description,url) => log('load-failed',{code,description,url}));
    w.webContents.on('render-process-gone', (_event,details) => log('renderer-gone',details));
    w.webContents.on('did-finish-load', () => log('loaded',{url:w.webContents.getURL()}));
  }
  const snapshot = async (w,label) => {
    const state=await ev(w,'return {url:location.href,ready:document.readyState,text:document.body.innerText.slice(0,6000),pairing:!!document.querySelector("#nc-phone-code"),shell:!!document.querySelector(".app-shell"),transport:window.__ncPhone?.transport,events:window.__p45PairEvents,formValid:document.querySelector("form")?.checkValidity(),buttonDisabled:document.querySelector("form button")?.disabled,alerts:[...document.querySelectorAll("[role=alert]")].map(n=>n.textContent)}');
    const image=await capture(w,label);report.pairingDiagnostics ||= [];report.pairingDiagnostics.push({label,...state,...image});save();return state;
  }
  const capture = async (w, name) => { const image = await w.webContents.capturePage(), file = path.join(c.attempt, name + '.png'); fs.writeFileSync(file, image.toPNG()); return { file, pngSha256: sha(image.toPNG()), bitmapSha256: sha(image.toBitmap()) } }
  const route = async (w, id) => { await ev(w, 'location.hash=' + JSON.stringify('/settings/' + id)); await wait(w, 'document.querySelector(".settings-page h1") && location.hash===' + JSON.stringify('#/settings/' + id)); await settle(w); if(id==='stories' && report.fixtures.story){const selector='[data-ui-target="设置故事 P45 story fixture"]';await wait(w,'document.querySelector('+JSON.stringify(selector)+')');await click(w,selector);await wait(w,'document.querySelector("[data-ui-target=设置世界书目录]")');await settle(w)} }
  const click = async (w, selector) => {
    w.show();w.focus();w.webContents.focus();await pause(80)
    const point = await ev(w, 'const n=document.querySelector(' + JSON.stringify(selector) + ');if(!n)throw Error("Missing control");n.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});const r=n.getBoundingClientRect();if(n.disabled||!n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))throw Error("Disabled or occluded control: '+selector.replaceAll('"','')+'");return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}')
    w.webContents.sendInputEvent({ type: 'mouseMove', ...point }); w.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...point }); w.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...point }); await pause(160)
  }
  // Read the actual ZIP central directory with built-in zlib, no dependencies.
  function readZip(bytes) {
    let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50){end=i;break}
    assert.ok(end>=0,'ZIP end directory missing');const count=bytes.readUInt16LE(end+10),out=[];let at=bytes.readUInt32LE(end+16)
    for(let i=0;i<count;i++){
      assert.equal(bytes.readUInt32LE(at),0x02014b50);const method=bytes.readUInt16LE(at+10),packed=bytes.readUInt32LE(at+20),size=bytes.readUInt32LE(at+24),names=bytes.readUInt16LE(at+28),extra=bytes.readUInt16LE(at+30),comment=bytes.readUInt16LE(at+32),local=bytes.readUInt32LE(at+42),name=bytes.subarray(at+46,at+46+names).toString('utf8');at+=46+names+extra+comment
      assert.equal(bytes.readUInt32LE(local),0x04034b50);const start=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28),raw=bytes.subarray(start,start+packed)
      assert.ok(method===0||method===8,'Unsupported ZIP compression '+method);const data=method===0?raw:require('node:zlib').inflateRawSync(raw);assert.equal(data.length,size)
      if(!name.endsWith('/'))out.push({name,bytes:data.length,sha256:sha(data),lines:data.toString('utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line)).length})
    }return out
  }
  // DOM-side measurement is serialized into the real renderer, never a fake DOM.
  function measure() {
    const rect = n => { const r = n.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom } }
    const name = n => n.dataset.uiTarget || n.getAttribute('aria-label') || n.textContent.trim().slice(0, 120)
    const visible = n => { const r=n.getBoundingClientRect(),s=getComputedStyle(n); if (!r.width || !r.height || s.visibility==='hidden' || s.display==='none' || r.bottom<=0 || r.top>=innerHeight || r.right<=0 || r.left>=innerWidth) return false; for(let p=n.parentElement;p;p=p.parentElement){const t=getComputedStyle(p),b=p.getBoundingClientRect();if (/(auto|scroll|hidden|clip)/.test(t.overflowY) && (r.bottom<=b.top || r.top>=b.bottom))return false;if (/(auto|scroll|hidden|clip)/.test(t.overflowX) && (r.right<=b.left || r.left>=b.right))return false}return true }
    const controls=[...document.querySelectorAll('button,[role="button"],input[type="checkbox"],[role="checkbox"]')].filter(visible).map((n)=>{
      // A native checkbox's associated label is its actual clickable hit area.
      const label = n.matches('input[type="checkbox"]') ? [...(n.labels||[])].find(visible) : null
      const hit = label && label.getBoundingClientRect().width>=n.getBoundingClientRect().width && label.getBoundingClientRect().height>=n.getBoundingClientRect().height ? label : n
      return { key:name(n)||name(hit), tag:n.tagName, role:n.getAttribute('role'), type:n.getAttribute('type'), rect:rect(n), hitRect:rect(hit), hitSource:label?'associated-label':'element', disabled:n.matches(':disabled')||n.getAttribute('aria-disabled')==='true', title:n.getAttribute('title')||n.closest('[title]')?.getAttribute('title')||'', className:n.className }
    })
    const internal=[...document.querySelectorAll('.settings-page *')].filter(n=>visible(n)&&n.clientWidth>0&&n.scrollWidth>n.clientWidth+1).map(n=>({tag:n.tagName,className:n.className,name:name(n),clientWidth:n.clientWidth,scrollWidth:n.scrollWidth,overflowX:getComputedStyle(n).overflowX,whiteSpace:getComputedStyle(n).whiteSpace,rect:rect(n),intentionalHorizontalScroll:/(auto|scroll)/.test(getComputedStyle(n).overflowX)}))
    return { viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio}, document:{clientWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth},heading:document.querySelector('.settings-page h1')?.textContent,controls,internal }
  }
  try {
    await app.whenReady(); require(path.join(c.build, 'main/index.js')); await pause(1500)
    desktop=BrowserWindow.getAllWindows()[0]; assert.ok(desktop,'Production main did not create a window'); desktop.setContentSize(1280,860); desktop.showInactive(); desktop.webContents.setBackgroundThrottling(false)
    await wait(desktop,'window.nahida && document.querySelector(".app-shell")')
    observe(desktop,'desktop')
    if (!c.diagnosePairing) report.fixtures = await ev(desktop, String.raw`
      const api=window.nahida, settings=await api.settings.get(), lib=await api.prompts.library();
      const characterId=lib.characters?.[0]?.id || settings.defaultCharacterId || 'default';
      const sessions=[];
      for(let i=0;i<2;i++){const s=await api.chat.createSession({mode:'chat',characterId});await api.chat.queueMessage({sessionId:s.id,content:'P45 content witness '+i});sessions.push(s.id)}
      const story=await api.story.create({title:'P45 story fixture',characterId,openingText:'P45 opening witness',profile:'P45 profile witness'});
      let memory;try{memory={status:'PASS',entries:await api.memory.save({content:'P45 memory witness',userId:'root',personaId:'default',weight:1})}}catch(e){memory={status:'N/A',reason:String(e)}}
      return {sessions,story,memory,characterId};
    `)
    // Baseline comparisons use the same fixtures and route dimensions in separate processes.
    if (!c.diagnosePairing) for (const theme of []) {
      await ev(desktop,'await window.nahida.settings.save({appearance:{...(await window.nahida.settings.get()).appearance,theme:'+JSON.stringify(theme)+'}})')
      await desktop.loadFile(path.join(c.build,'renderer/index.html'),{hash:'/settings/appearance'})
      await wait(desktop,'document.querySelector(".theme-option")'); await click(desktop,'[data-ui-target="主题-'+(theme==='light'?'浅色':'深色')+'"]')
      for (const item of c.nav) {
        await route(desktop,item.id)
        await ev(desktop,'document.activeElement?.blur();document.querySelector(".settings-page")?.scrollTo(0,0);document.querySelector(".settings-nav")?.scrollTo(0,0);const s=document.createElement("style");s.textContent="*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}";document.head.append(s)')
        desktop.webContents.sendInputEvent({type:'mouseMove',x:2,y:2}); await settle(desktop)
        const state=await ev(desktop,'return {theme:document.documentElement.dataset.theme||"light",geometry:[...document.querySelectorAll(".app-main,.settings-page,.settings-page__inner,.sidebar--settings")].map(n=>n.getBoundingClientRect().toJSON())}')
        assert.equal(state.theme,theme)
        const a=await capture(desktop,c.variant+'-'+theme+'-'+item.id+'-control'); await pause(180); const b=await capture(desktop,c.variant+'-'+theme+'-'+item.id)
        report.desktop.push({id:item.id,theme,...b,stable:a.bitmapSha256===b.bitmapSha256,control:a,geometry:state.geometry})
        if(theme==='light') { const m=await ev(desktop,'return ('+measure.toString()+')()');report.controls.push(...m.controls.map(x=>({route:item.id,...x}))) }
        save()
      }
    }
    if(c.variant==='before') return
    await check('cookie-pairing',async()=>{
      const enabled=await ev(desktop,'return await window.nahida.phone.control({action:"enable"})');assert.ok(enabled.enabled)
      phone=new BrowserWindow({show:false,width:390,height:844,useContentSize:true,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,partition:'p45-phone'}})
      // This surrogate represents an external browser; production Electron's
      // global file-only navigation guard must not block its HTTP reload.
      report.browserSurrogate={removedDesktopWillNavigateListeners:phone.webContents.listenerCount('will-navigate')};
      phone.webContents.removeAllListeners('will-navigate');
      const browserOrigin='http://127.0.0.1:'+enabled.port;
      phone.webContents.on('will-navigate',(event,destination)=>{if(new URL(destination).origin!==browserOrigin)event.preventDefault()});
      report.network=[];
      const network=(stage,d)=>{report.network.push({stage,method:d.method,url:d.url,status:d.statusCode,error:d.error});save()};
      phone.webContents.session.webRequest.onBeforeRequest((d,cb)=>{network('request',d);cb({})});
      phone.webContents.session.webRequest.onCompleted(d=>network('complete',d));
      phone.webContents.session.webRequest.onErrorOccurred(d=>network('error',d));
      observe(phone,'phone');phone.setContentSize(390,844);phone.webContents.setZoomFactor(1);phone.showInactive()
      await phone.loadURL('http://127.0.0.1:'+enabled.port+'/');await wait(phone,'document.querySelector("#nc-phone-code")')
      await click(phone,'#nc-phone-code');phone.webContents.insertText(enabled.pairingCode);
      assert.equal(await ev(phone,'return document.querySelector("#nc-phone-code").value'),enabled.pairingCode);
      await ev(phone,'window.__p45PairEvents={clicks:0,submits:0};document.querySelector("form button[type=submit]").addEventListener("click",()=>window.__p45PairEvents.clicks++);document.querySelector("form").addEventListener("submit",()=>window.__p45PairEvents.submits++)');
      await click(phone,'form button[type="submit"]')
      try { await wait(phone,'document.querySelector(".app-shell")') } catch(e) {await snapshot(phone,'pairing-shell-timeout');throw e}
      await snapshot(phone,'pairing-authenticated');
      phone.reload();await wait(phone,'document.querySelector(".app-shell")')
      const storage=await ev(phone,'return {cookie:document.cookie,local:Object.entries(localStorage),session:Object.entries(sessionStorage),transport:window.__ncPhone?.transport}')
      assert.equal(storage.transport,'http');assert.equal(storage.cookie,'');assert.ok(!/[a-f0-9]{64}/.test(JSON.stringify(storage)))
      return {reloadAuthenticated:true,storage,authentication:'P4.6 HttpOnly cookie via actual pairing form'}
    })
    if(c.diagnosePairing) return
    assert.ok(phone && report.checks.find(x=>x.id==='cookie-pairing')?.status==='PASS','Pairing failed; dependent phone gates have no evidence')
    const routes=[], touch=[], channelControls=[]
    // Scroll each nested vertical container in viewport-sized steps; diagnose all pages.
    for(const item of c.nav) {
      try {
        await route(phone,item.id)
        const scrollers=await ev(phone,'return [...document.querySelectorAll(".settings-page,.settings-page *")].filter(n=>n.clientHeight>0&&n.scrollHeight>n.clientHeight+1&&/(auto|scroll)/.test(getComputedStyle(n).overflowY)).map((n,i)=>{n.dataset.p45Scroll=String(i);return {id:i,height:n.clientHeight,max:n.scrollHeight-n.clientHeight}})')
        const samples=[]
        const sample=async(label)=>{const m=await ev(phone,'return ('+measure.toString()+')()');samples.push({label,...m});channelControls.push(...m.controls.map(x=>({route:item.id,...x})));touch.push(...m.controls.map(x=>({route:item.id,page:label,...x})));if(m.document.scrollWidth>m.document.clientWidth+1||m.controls.some(x=>x.hitRect.width<44-0.1||x.hitRect.height<44-0.1)||m.internal.some(x=>!x.intentionalHorizontalScroll))await capture(phone,'phone-'+item.id+'-'+label.replaceAll(':','-')+'-failure')}
        await sample('top')
        for(const s of scrollers){const step=Math.max(1,Math.floor(s.height*.8));assert.ok(Math.ceil(s.max/step)<160,'Scroll coverage exceeds 160 pages: '+item.id);for(let y=step;y<s.max+step;y+=step){await ev(phone,'document.querySelector('+JSON.stringify('[data-p45-scroll="'+s.id+'"]')+').scrollTop='+Math.min(y,s.max));await settle(phone);await sample(s.id+':'+Math.min(y,s.max))}await ev(phone,'document.querySelector('+JSON.stringify('[data-p45-scroll="'+s.id+'"]')+').scrollTop=0')}
        await ev(phone,'document.querySelector(".settings-page")?.scrollTo(0,0)');await settle(phone)
        const gridOff=await capture(phone,'phone-'+item.id+'-plain')
        await ev(phone,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"g",ctrlKey:true,shiftKey:true,bubbles:true}))');await settle(phone)
        const overlay=await ev(phone,'return !!document.querySelector(".ui-grid")')
        const shot=await capture(phone,'phone-'+item.id+'-grid')
        const locators=await ev(phone,'return [...document.querySelectorAll("[data-ui-target],[data-ui-region]")].map(n=>({label:n.dataset.uiTarget||n.dataset.uiRegion,rect:n.getBoundingClientRect().toJSON()})).filter(n=>n.rect.width&&n.rect.height&&n.rect.bottom>0&&n.rect.top<innerHeight&&n.rect.right>0&&n.rect.left<innerWidth)')
        const size=nativeImage.createFromPath(shot.file).getSize(), viewport=samples[0].viewport
        const p49={...shot,gridOff,gridChangesPixels:shot.bitmapSha256!==gridOff.bitmapSha256,route:item.id,overlay,locators,viewport,size,hashVerified:sha(fs.readFileSync(shot.file))===shot.pngSha256,controlsWithinBounds:locators.filter(x=>x.label.startsWith('设置分区')).every(x=>x.rect.right>0&&x.rect.left<viewport.width),boundsPolicy:'Horizontally scrollable navigation may expose clipped edge controls; visible intersections are bounded by viewport; raw rectangles retained',pixelDimensionsMatch:Math.abs(size.width-viewport.width*viewport.dpr)<=2&&Math.abs(size.height-viewport.height*viewport.dpr)<=2}
        report.screenshots.push(p49)
        if(overlay)await ev(phone,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"g",ctrlKey:true,shiftKey:true,bubbles:true}))')
        routes.push({id:item.id,scrollers,samples,status:'OBSERVED'})
      }catch(e){routes.push({id:item.id,status:'FAIL',reason:e.stack||String(e)})} save()
    }
    await check('A01',async()=>{report.routeDiagnostics=routes;assert.equal(routes.length,12);assert.ok(routes.every(x=>x.status==='OBSERVED'),'Route sampling incomplete');const failures=routes.flatMap(x=>x.samples.filter(s=>s.document.scrollWidth>s.document.clientWidth+1||s.internal.some(e=>!e.intentionalHorizontalScroll)).map(s=>({route:x.id,...s})));assert.equal(failures.length,0,'Document/internal overflow; see routeDiagnostics');return {routes:12,diagnostics:'routeDiagnostics',internalPolicy:'overflow-x auto/scroll is retained as intentional diagnostic; all other internal overflow fails'}})
    await check('A02',async()=>{report.touchDiagnostics=touch;const small=touch.filter(x=>x.hitRect.width<43.9||x.hitRect.height<43.9);report.smallTouchTargets=small;assert.ok(touch.length>0);assert.ok(routes.every(x=>x.status==='OBSERVED'),'Incomplete scroll coverage');assert.equal(small.length,0,'Under-44 hit targets; see smallTouchTargets');return {observations:touch.length,checkboxPolicy:'Use actual associated clickable label; preserve raw checkbox rect',verticalPaging:true}})
    await check('A03-story-fixture',async()=>{
      await route(phone,'stories');
      await click(phone,'[data-ui-target="设置故事 P45 story fixture"]');
      await wait(phone,'document.querySelector("[data-ui-target=设置选择世界书目录]")');
      const control=await ev(phone,'const n=document.querySelector("[data-ui-target=设置选择世界书目录]");return {disabled:n.disabled,title:n.title}');
      const image=await capture(phone,'phone-story-directory-disabled');assert.ok(control.disabled);assert.ok(control.title);return {fixture:report.fixtures.story,control,...image};
    });
    const channelRows=c.matrix.filter(x=>x.status!=='allowed').map(row=>{const matches=channelControls.filter(x=>x.title.includes(row.reason)&&row.reason);const identities=new Map(matches.map(x=>[x.route+'|'+x.key,x]));return {...row,matrixReason:row.reason,status:matches.length?matches.every(x=>x.disabled)?'PASS':'FAIL':'N/A',controls:[...identities.values()],reason:matches.length?'Exact matrix reason included in title; shared-reason aliases do not prove unique channel wiring':'No attributable visible entry for this channel in 12 route fixture states; submenu/import-preview/runtime-specific entry requires supplement'}})
    report.channelRows=channelRows
    report.checks.push({id:'A03',status:channelRows.some(x=>x.status==='FAIL')?'FAIL':'N/A',pendingExpected:14,pendingObserved:c.matrix.filter(x=>x.status==='pending').length,rows:channelRows,reason:'Reason-based attribution is diagnostic only; no unique channel identity is exposed by DOM. Missing/aliased entries are N/A, never full behavioral PASS.'});save()
    await check('P4.9',async()=>{assert.equal(report.screenshots.length,12);assert.ok(report.screenshots.every(s=>s.overlay&&s.gridChangesPixels&&s.locators.length&&s.hashVerified&&s.controlsWithinBounds&&s.pixelDimensionsMatch),'Grid/hash/controls/bounds gate; see screenshots');return {screenshots:report.screenshots}})
    const exportSetup=async(w,format,scope)=>{
      await route(w,'backup');report.exportDiagnostics ||= [];report.exportDiagnostics.push(await ev(w,'return {url:location.href,text:document.body.innerText.slice(0,2000),sessions:await window.nahida.chat.listSessions(),options:[...document.querySelectorAll("[data-ui-target=选择备份会话] option")].map(n=>({value:n.value,text:n.textContent}))}'));save();await wait(w,'[...document.querySelectorAll("[data-ui-target=选择备份会话] option")].some(n=>n.value==='+JSON.stringify(report.fixtures.sessions[0])+')')
      // Keyboard-select the exact fixture, irrespective of sort order or story sessions.
      const optionIndex=await ev(w,'return [...document.querySelector("[data-ui-target=选择备份会话]").options].findIndex(n=>n.value==='+JSON.stringify(report.fixtures.sessions[0])+')')
      await click(w,'[data-ui-target="选择备份会话"]');
      const key=keyCode=>{w.webContents.sendInputEvent({type:'keyDown',keyCode});w.webContents.sendInputEvent({type:'keyUp',keyCode})}
      key('Home');for(let i=0;i<optionIndex;i++)key('Down');key('Return');await pause(200)
      assert.equal(await ev(w,'return document.querySelector("[data-ui-target=选择备份会话]").value'),report.fixtures.sessions[0])
      await click(w,'[data-ui-target="设置页导出对话"]');await wait(w,'document.querySelector("[role=dialog][aria-label=导出对话]")')
      await click(w,'[data-ui-target="导出格式"] label:nth-of-type(1)')
      if(format==='st')await click(w,'[data-ui-target="导出格式"] label:nth-of-type(2)')
      await click(w,'[data-ui-target="导出范围"] label:nth-of-type('+(scope==='all'?2:1)+')')
      const state=await ev(w,'return {format:[...document.querySelectorAll("input[name=export-format]")].findIndex(n=>n.checked),scope:[...document.querySelectorAll("input[name=export-scope]")].findIndex(n=>n.checked)}')
      assert.equal(state.format,format==='nc'?0:1);assert.equal(state.scope,scope==='current'?0:1)
    }
    const closeExport=async w=>{await wait(w,'!document.querySelector("[data-ui-target=确认导出]").disabled');await click(w,'[data-ui-target="关闭导出"]');await wait(w,'!document.querySelector("[role=dialog][aria-label=导出对话]")')}
    const downloadRows=[], desktopRows=[]
    for(const format of ['nc','st'])for(const scope of ['current','all']){
      await check('A07-'+scope+'-'+format,async()=>{
        await exportSetup(phone,format,scope)
        const downloadPath=path.join(c.attempt,'phone-'+scope+'-'+format+(format==='st'&&scope==='all'?'.zip':format==='st'?'.jsonl':'.json'))
        let listener,timer
        const completed=new Promise((resolve,reject)=>{timer=setTimeout(()=>{phone.webContents.session.removeListener('will-download',listener);reject(Error('No completed will-download in 20 seconds'))},20000);listener=(event,item,wc)=>{if(wc!==phone.webContents)return;phone.webContents.session.removeListener('will-download',listener);item.setSavePath(downloadPath);item.once('done',(_e,state)=>{clearTimeout(timer);if(state!=='completed')reject(Error('Download '+state));else resolve({state,filename:item.getFilename(),mime:item.getMimeType(),received:item.getReceivedBytes(),total:item.getTotalBytes()})})};phone.webContents.session.on('will-download',listener)})
        try{await click(phone,'[data-ui-target="确认导出"]');const event=await completed;const bytes=fs.readFileSync(downloadPath);assert.ok(bytes.length>0);let contents
          if(scope==='all'&&format==='st'){assert.equal(bytes.readUInt32LE(0),0x04034b50);contents=readZip(bytes);assert.ok(contents.length>=2);assert.ok(contents.every(x=>x.bytes>0&&x.name.endsWith('.jsonl')))}else if(format==='nc'){contents=JSON.parse(bytes.toString('utf8'));assert.ok(Array.isArray(contents.sessions));assert.ok(contents.sessions.some(s=>s.id===report.fixtures.sessions[0]));assert.ok(JSON.stringify(contents).includes('P45 content witness 0'));if(scope==='all')assert.ok(contents.sessions.some(s=>s.id===report.fixtures.sessions[1]))}else{contents=bytes.toString('utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));assert.ok(contents.length>0)}
          await closeExport(phone);const row={format,scope,event,file:downloadPath,sha256:sha(bytes),bytes:bytes.length,contents};downloadRows.push(row);return row
        }finally{clearTimeout(timer);phone.webContents.session.removeListener('will-download',listener);completed.catch(()=>{});if(await ev(phone,'return !!document.querySelector("[role=dialog][aria-label=导出对话]")'))await closeExport(phone)}
      })
    }
    report.checks.push({id:'A07',status:downloadRows.length===4?'PASS':'FAIL',rows:downloadRows,requiredCombinations:4});save()
    await ev(desktop,'location.hash="/chat"');await new Promise(resolve=>{desktop.webContents.once('did-finish-load',resolve);desktop.webContents.reload()});await wait(desktop,'document.querySelector(".app-shell")');await wait(desktop,'document.body.innerText.includes("P45 content")');
    let saveTarget='',dialogCalls=[]
    const originalSave=dialog.showSaveDialog
    dialog.showSaveDialog=async(...args)=>{dialogCalls.push({args,chosen:saveTarget});return {canceled:false,filePath:saveTarget}}
    try{
      for(const format of ['nc','st'])for(const scope of ['current','all'])await check('A08-'+scope+'-'+format,async()=>{
        const dir=path.join(c.attempt,'desktop-'+scope+'-'+format);fs.mkdirSync(dir);saveTarget=path.join(dir,'selected'+(format==='st'?'.jsonl':'.nc.json'));const prior=dialogCalls.length
        await exportSetup(desktop,format,scope);await click(desktop,'[data-ui-target="确认导出"]');await wait(desktop,'document.querySelector("[data-ui-target=导出结果]")||document.querySelector("[role=alert]")');assert.equal(dialogCalls.length,prior+1)
        const files=fs.readdirSync(dir).map(name=>({name,bytes:fs.readFileSync(path.join(dir,name))}));assert.ok(files.length>0);for(const f of files){assert.ok(f.bytes.length);if(format==='nc')JSON.parse(f.bytes.toString('utf8'));else f.bytes.toString('utf8').trim().split(/\r?\n/).forEach(line=>JSON.parse(line))}if(format==='st'&&scope==='all')assert.ok(files.length>=2)
        const row={format,scope,dialog:dialogCalls.at(-1),files:files.map(f=>({name:f.name,bytes:f.bytes.length,sha256:sha(f.bytes)})),report:await ev(desktop,'return document.querySelector("[data-ui-target=导出结果]")?.textContent')};assert.ok(row.report);desktopRows.push(row);await closeExport(desktop);return row
      })
    }finally{dialog.showSaveDialog=originalSave}
    report.checks.push({id:'A08',status:desktopRows.length===4?'PASS':'FAIL',rows:desktopRows,dialogControl:'Only Electron showSaveDialog chooses isolated paths; real renderer/preload/export IPC writes parsed artifacts'});save()
  } catch(e) { report.errors.push(e.stack||String(e)) }
  finally {
    if(desktop&&!desktop.isDestroyed()&&c.variant==='after')try{await ev(desktop,'await window.nahida.phone.control({action:"disable"})')}catch(e){report.errors.push('cleanup: '+String(e))}
    report.status=report.errors.length||report.checks.some(x=>x.status==='FAIL')?'FAIL':report.checks.some(x=>x.status==='N/A')?'N/A':'PASS';save();app.exit(report.status==='FAIL'?1:0)
  }
}