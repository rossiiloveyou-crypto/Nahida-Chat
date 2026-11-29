#!/usr/bin/env node
/** P4: production HTTP/shim/SSE/React in an independent no-preload Chromium window. */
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-phone-p4-'))
const receipt = path.join(temp, 'result.json'), userData = path.join(temp, 'userData')
const esbuild = require(path.join(root, 'node_modules/.pnpm', fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('esbuild@')), 'node_modules/esbuild'))
let child
try {
  fs.mkdirSync(userData)
  fs.mkdirSync(evidence, { recursive: true })
  fs.writeFileSync(path.join(evidence,'p4-launch.log'),'bundling\n')
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ provider: 'mock', memory: { enabled: false, autoExtract: false }, bridge: { enabled: false }, permission: { mode: 'approve' } }))
  const source = file => JSON.stringify(path.join(root, file).replaceAll('\\', '/'))
  const entry = path.join(temp, 'entry.ts'), bundle = path.join(temp, 'server.cjs')
  fs.writeFileSync(entry, [
    ['registerIpcHandlers', 'src/main/ipc/index.ts'], ['phoneService', 'src/main/features/phone/service.ts'],
    ['dispatch', 'src/main/features/phone/registry.ts'], ['IPC', 'src/shared/ipc.ts'],
    ['chatService', 'src/main/features/chat/chatService.ts']
  ].map(([names, file]) => 'export { ' + names + ' } from ' + source(file)).join('\n'))
  await esbuild.build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], alias: { '@shared': path.join(root, 'src/shared') }, define: { __dirname: JSON.stringify(path.join(root, 'out/main')) }, logLevel: 'silent' })
  fs.appendFileSync(path.join(evidence,'p4-launch.log'),'bundle ready\n')
  const runner = path.join(temp, 'runner.cjs')
  fs.writeFileSync(runner, 'const config = ' + JSON.stringify({ root, evidence, userData, receipt, bundle }) + ';\n(' + run.toString() + ')(config)')
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  child = spawn(require('electron'), [runner], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  fs.appendFileSync(path.join(evidence,'p4-launch.log'),'electron pid '+child.pid+'\n')
  for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { output = (output + b).slice(-14000);fs.appendFileSync(path.join(evidence,'p4-launch.log'),b) })
  const timer = setTimeout(() => child.kill(), 180000)
  const exit = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done) })
  clearTimeout(timer)
  assert.ok(fs.existsSync(receipt), 'No Chromium receipt: ' + exit + ' ' + output)
  const result = JSON.parse(fs.readFileSync(receipt, 'utf8'))
  const dest = path.join(evidence, 'p4-layout.json')
  if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + '.attempt-' + Date.now(), fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(dest, JSON.stringify({ ...result, exit }, null, 2) + '\n')
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = result.status === 'PASS' && exit === 0 ? 0 : 1
} finally {
  if (child && child.exitCode === null) child.kill()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
}

async function run(config) {
  const { app, BrowserWindow, nativeImage } = require('electron')
  const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
  const { createHash } = require('node:crypto')
  const sha = bytes => createHash('sha256').update(bytes).digest('hex')
  app.setPath('userData', config.userData); app.setAppPath(config.root)
  app.commandLine.appendSwitch('disable-http-cache')
  app.commandLine.appendSwitch('force-device-scale-factor', '1')
  const checks = [], screenshots = [], errors = []
  let phone, service, current = 'setup', loaded = false
  const progress = stage => fs.writeFileSync(path.join(config.evidence, 'p4-progress.json'), JSON.stringify({stage,time:new Date().toISOString()}))
  const watchdog = setTimeout(() => { fs.writeFileSync(config.receipt, JSON.stringify({status:'FAIL',errors:[{stage:current,error:'runner deadline'}],checks,screenshots})); app.exit(1) }, 120000)
  const evaluate = body => phone.webContents.executeJavaScript('(async()=>{' + body + '})()')
  const pause = ms => new Promise(done => setTimeout(done, ms))
  const cdp = async (name,args) => { let timer;try{return await Promise.race([phone.webContents.debugger.sendCommand(name,args),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('CDP deadline: '+name)),10000)})])}finally{clearTimeout(timer)} }
  const wait = async expression => {
    const until = Date.now() + 12000
    while (Date.now() < until) { if (await evaluate('return !!(' + expression + ')')) return; await pause(30) }
    throw Error('Timeout: ' + expression)
  }
  const settle = async () => { await evaluate('await document.fonts.ready; await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))'); await pause(220) }
  const check = async (id, work) => {
    current = id; progress(id)
    try { const data = await work(); checks.push({ id, status: 'PASS', ...data }) }
    catch(error) { checks.push({ id, status: 'FAIL', error: error.stack }); throw error }
  }
  const metric = async (width, height) => {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 3, mobile: true })
    await settle()
  }
  const click = async selector => {
    const point = await evaluate('const node=document.querySelector('+JSON.stringify(selector)+');if(!node)throw Error("Missing click target");const r=node.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}')
    await phone.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point })
    await phone.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point })
    await settle()
  }
  const geometry = () => evaluate('const r=document.querySelector(".composer").getBoundingClientRect(),list=document.querySelector(".message-list"),last=[...document.querySelectorAll("[data-message-id]")].at(-1)?.getBoundingClientRect();return {width:innerWidth,height:innerHeight,visual:visualViewport.height,doc:document.documentElement.scrollWidth,client:document.documentElement.clientWidth,chat:document.querySelector(".chat-page").getBoundingClientRect().width,composer:{top:r.top,bottom:r.bottom,height:r.height,paddingBottom:parseFloat(getComputedStyle(document.querySelector(".composer")).paddingBottom)},keyboard:document.documentElement.dataset.phoneKeyboard,tail:last?{top:last.top,bottom:last.bottom}:null,list:list?{top:list.getBoundingClientRect().top,bottom:list.getBoundingClientRect().bottom,scrollHeight:list.scrollHeight,scrollTop:list.scrollTop,clientHeight:list.clientHeight,gap:list.scrollHeight-list.scrollTop-list.clientHeight}:null}')
  const noOverflow = async () => {
    const value = await evaluate('const d=document.documentElement;return {scrollWidth:d.scrollWidth,clientWidth:d.clientWidth,offenders:[...document.querySelectorAll(".app-shell *")].filter(n=>{const r=n.getBoundingClientRect();return !n.closest(".sidebar[inert]") && getComputedStyle(n).visibility!=="hidden" && r.width && (r.right>d.clientWidth+1||r.left < -1)}).slice(0,20).map(n=>({selector:n.tagName+"."+String(n.className).replaceAll(" ","."),width:n.getBoundingClientRect().width,left:n.getBoundingClientRect().left,right:n.getBoundingClientRect().right}))}')
    assert.ok(value.scrollWidth <= value.clientWidth + 1, JSON.stringify(value)); return value
  }
  const touch = async () => {
    const value = await evaluate('const targets=[...document.querySelectorAll("button,[role=button],.settings-entry")].filter(n=>{const r=n.getBoundingClientRect();if(!r.width||!r.height||n.closest("[inert]"))return false;const s=getComputedStyle(n);if(s.visibility==="hidden"||s.display==="none"||Number(s.opacity)===0)return false;const x=Math.min(innerWidth-1,Math.max(0,r.x+r.width/2)),y=Math.min(innerHeight-1,Math.max(0,r.y+r.height/2));const hit=document.elementFromPoint(x,y);return r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth&&(hit===n||n.contains(hit))});return {total:targets.length,targets:targets.map(n=>{const r=n.getBoundingClientRect();return {selector:n.tagName+"."+String(n.className),label:n.getAttribute("aria-label")||n.textContent.trim().slice(0,28),width:r.width,height:r.height}})}')
    value.failures = value.targets.filter(r => r.width < 43.99 || r.height < 43.99)
    assert.deepEqual(value.failures, [], JSON.stringify(value)); return value
  }
  const snapshot = async name => {
    await evaluate('if(!document.querySelector(".ui-grid"))window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))')
    await settle()
    const image = await phone.webContents.debugger.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    const bytes = Buffer.from(image.data, 'base64'), filename = name + '.png'
    fs.writeFileSync(path.join(config.evidence, filename), bytes)
    const locators = await evaluate('return [...document.querySelectorAll("[data-ui-target],[data-ui-region]")].map(n=>{const r=n.getBoundingClientRect();return {label:n.dataset.uiTarget??n.dataset.uiRegion,x:r.x,y:r.y,width:r.width,height:r.height,visible:r.width>0&&r.height>0&&getComputedStyle(n).visibility!=="hidden"&&!n.closest("[inert]")}})')
    const gridHash=sha(bytes),controls=await touch(),bounds=await noOverflow()
    assert.equal(sha(fs.readFileSync(path.join(config.evidence,filename))),gridHash)
    screenshots.push({ filename, sha256:gridHash, locators, gate:{status:'PASS',hash:true,controls:controls.total,bounds:bounds.scrollWidth<=bounds.clientWidth+1} })
    console.log('PASS P4.9 grid hash/controls/bounds '+filename)
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))')
    await settle()
    const cleanImage=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false}),cleanBytes=Buffer.from(cleanImage.data,'base64'),cleanFilename=name.replace(/-grid$/,'')+'-clean.png'
    fs.writeFileSync(path.join(config.evidence,cleanFilename),cleanBytes)
    screenshots[screenshots.length-1].clean={filename:cleanFilename,sha256:sha(cleanBytes)}
  }
  try {
    progress('app-ready-wait');await app.whenReady();progress('require-bundle')
    const mod = require(config.bundle); progress('register-ipc');mod.registerIpcHandlers(); service = mod.phoneService;progress('create-session')
    const first = await mod.dispatch(mod.IPC.chatCreate, [{ title: '手机聊天布局 · 历史会话', mode: 'chat' }])
    mod.chatService.appendMessages(first.id, Array.from({length:26},(_,i)=>({id:'p4-message-'+i,role:i%2?'assistant':'user',content:i===25?'已到最后一条，输入区与消息应清晰可见。':'第 '+(i+1)+' 条 · '+ '雨后的花园很安静。'.repeat(9),createdAt:Date.now()+i,status:'done'})))
    const long = await mod.dispatch(mod.IPC.chatCreate, [{ title: '长内容与块内滚动', mode: 'chat' }])
    const longText = 'https://example.test/'+ 'verylongurl'.repeat(70)+'\n\n~~~js\nconst longLine = "'+ 'abcdef'.repeat(180)+'"\n~~~\n\n| '+Array(12).fill('Long_column_heading').join(' | ')+' |\n| '+Array(12).fill('---').join(' | ')+' |\n| '+Array(12).fill('cell_value').join(' | ')+' |\n\n![本地图片](/assets/'+fs.readdirSync(path.join(config.root,'out/renderer/assets')).find(n=>n.startsWith('avatar_transparent-'))+')'
    mod.chatService.appendMessages(long.id,[{id:'p4-long',role:'assistant',content:longText,createdAt:Date.now(),status:'done'}])
    await mod.dispatch(mod.IPC.chatCreate, [{ title: 'P4 空会话', mode: 'chat' }])
    progress('enable-service');const enabled = await service.control({action:'enable'});progress('pairing')
    const base = 'http://127.0.0.1:'+enabled.port+'/'
    phone = new BrowserWindow({show:false,width:1280,height:860,useContentSize:true,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}})
    const paired = await (await fetch(base+'api/pair',{method:'POST',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json'},body:JSON.stringify({code:enabled.pairingCode,name:'P4 Chromium layout'})})).json()
    assert.ok(paired.token);progress('paired')
    phone.webContents.on('render-process-gone',(_,detail)=>errors.push(detail.reason))
    progress('loading-page')
    await phone.loadURL(base+'#t='+paired.token); loaded = true
    phone.webContents.debugger.attach('1.3')
    progress('emulating-phone')
    await metric(390,844)
    await wait('document.querySelector(".phone-menu-button") && document.querySelector(".composer__input")')
    await settle()
    await check('A-01-empty',async()=>({geometry:await geometry(),overflow:await noOverflow()}))
    await check('A-05-empty',async()=>await touch())
    await snapshot('p4-390-empty-grid')
    await check('A-02',async()=>{
      assert.equal(await evaluate('return document.querySelector(".app-shell").dataset.drawer'),'closed')
      await click('.phone-menu-button')
      assert.equal(await evaluate('return document.querySelector(".app-shell").dataset.drawer'),'open')
      const open=await evaluate('return {matrix:getComputedStyle(document.querySelector(".sidebar")).transform,mainInert:document.querySelector(".app-main").inert,sidebarInert:document.querySelector(".sidebar").inert,history:history.length}')
      assert.match(open.matrix,/matrix\(1, 0, 0, 1, 0, 0\)/); assert.equal(open.mainInert,true);assert.equal(open.sidebarInert,false)
      const overflow=await noOverflow(),targets=await touch()
      await snapshot('p4-390-drawer-grid')
      // Real pointer input must be routed to the backdrop rather than the obscured chat.
      await phone.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x:380,y:200})
      await phone.webContents.debugger.sendCommand('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:380,y:200})
      await settle();assert.equal(await evaluate('return document.querySelector(".app-shell").dataset.drawer'),'closed')
      await click('.phone-menu-button')
      await evaluate('const b=[...document.querySelectorAll(".session-item__main")].find(b=>b.title==="手机聊天布局 · 历史会话");b.click()')
      await wait('document.querySelectorAll("[data-message-id]").length===10 && document.querySelector(".app-shell").dataset.drawer==="closed"')
      return {open,overflow,targets,backdrop:true,selectionCloses:true}
    })
    await check('A-01-conversation',async()=>({overflow:await noOverflow()}))
    await check('A-03',async()=>{const g=await geometry();assert.ok(g.chat>=g.width*.95);return g})
    await check('A-04',async()=>{const g=await geometry();assert.ok(g.composer.bottom<=g.visual+1);assert.ok(g.composer.paddingBottom>=12);return g})
    await check('A-05-conversation',async()=>await touch())
    await snapshot('p4-390-conversation-grid')
    await check('A-12',async()=>{
      const href=await evaluate('return location.href')
      await click('.phone-menu-button');await evaluate('history.back()');await pause(200)
      assert.equal(await evaluate('return document.querySelector(".app-shell").dataset.drawer'),'closed')
      assert.equal(await evaluate('return location.href'),href)
      await click('.phone-menu-button');await click('.phone-drawer-close')
      assert.equal(await evaluate('return location.href'),href)
      assert.equal(await evaluate('return document.activeElement.className'),'phone-menu-button')
      return {sameHref:true,hardwareBackCloses:true,closeButton:true,focusRestored:true}
    })
    await check('A-06',async()=>{
      await click('.composer__input')
      await phone.webContents.debugger.sendCommand('Input.insertText',{text:'P4 测试发送一条问候'})
      await click('.composer__action')
      await wait('document.querySelectorAll("[data-message-id]").length===10 && [...document.querySelectorAll(".message--assistant .bubble")].at(-1)?.textContent.includes("演示")')
      await pause(600)
      const g=await geometry();assert.ok(g.list.gap<=2,JSON.stringify(g));assert.ok(g.tail.bottom<=g.height+1,JSON.stringify(g));assert.ok(g.tail.bottom<=g.list.bottom+1,JSON.stringify(g))
      return {realDomSend:true,realMockProvider:true,...g}
    })
    await check('A-11',async()=>{
      await click('.composer__input');await metric(390,500)
      const g=await geometry();assert.ok(g.composer.bottom<=500+1);await noOverflow()
      await snapshot('p4-390-keyboard-resized-grid')
      await metric(390,844)
      return g
    })
    await check('F-08-visualViewport-fallback',async()=>{
      await evaluate('window.p4ViewportOriginal=Object.getOwnPropertyDescriptor(window,"visualViewport");window.p4Viewport=new EventTarget();Object.assign(window.p4Viewport,{height:500,offsetTop:0,scale:1});Object.defineProperty(window,"visualViewport",{configurable:true,value:window.p4Viewport});')
      // Remount the route so the hook subscribes to this explicit visual-only viewport fixture.
      await evaluate('location.hash="/settings/models"');await wait('!!document.querySelector(".app-shell--settings")')
      await evaluate('location.hash="/chat"');await wait('!!document.querySelector(".composer__input")')
      await settle();await click('.composer__input')
      await evaluate('window.p4Viewport.dispatchEvent(new Event("resize"))');await settle()
      const g=await geometry();assert.equal(g.height,844);assert.equal(g.visual,500);assert.ok(g.composer.bottom<=500+1);assert.equal(g.keyboard,'open')
      const before=await evaluate('const n=document.querySelector(".message-list");n.scrollTop=0;return n.scrollTop')
      await evaluate('window.dispatchEvent(new Event("nc:mobile-viewport"))');await settle()
      assert.equal(await evaluate('return document.querySelector(".message-list").scrollTop'),before)
      await evaluate('window.p4Viewport.height=844;window.p4Viewport.dispatchEvent(new Event("resize"))');await settle()
      const restored=await geometry();assert.equal(restored.keyboard,'closed');assert.ok(restored.list.gap<=2);assert.ok(restored.composer.bottom<=844+1)
      await evaluate('if(window.p4ViewportOriginal)Object.defineProperty(window,"visualViewport",window.p4ViewportOriginal);else delete window.visualViewport;delete window.p4Viewport;delete window.p4ViewportOriginal;location.reload()')
      await wait('!!document.querySelector(".phone-menu-button")');await settle()
      return {fixture:'visual viewport only; innerHeight unchanged; not a real keyboard',g,restored,scrollPaused:true}
    })
    await check('A-07',async()=>{
      await click('.phone-menu-button')
      await evaluate('const b=[...document.querySelectorAll(".session-item__main")].find(b=>b.title==="长内容与块内滚动");b.click()')
      await wait('!!document.querySelector(".bubble__md table")');await settle()
      const data=await evaluate('await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));return {containers:[...document.querySelectorAll(".message,.message__column,.bubble,.bubble__md")].map(n=>({selector:n.className,scroll:n.scrollWidth,client:n.clientWidth})),blocks:[...document.querySelectorAll(".bubble__md pre,.bubble__md table")].map(n=>({tag:n.tagName,width:n.getBoundingClientRect().width,client:n.clientWidth,scroll:n.scrollWidth,overflow:getComputedStyle(n).overflowX})),image:[...document.querySelectorAll(".bubble__md img")].map(n=>({width:n.width,natural:n.naturalWidth,complete:n.complete}))}')
      assert.ok(data.containers.length>=4);for(const c of data.containers)assert.ok(c.scroll<=c.client+1,JSON.stringify(c))
      assert.equal(data.blocks.length,2);for(const b of data.blocks){assert.equal(b.overflow,'auto');assert.ok(b.scroll>b.client)}
      assert.equal(data.image.length,0,'Existing Markdown allowlist excludes img; do not widen it in a layout phase')
      data.imageCoverage='Markdown image stripped by existing allowlist; CSS-only fixture follows, not end-to-end support'
      data.imageFixture=await evaluate('const host=document.querySelector(".bubble__md"),img=document.createElement("img");img.src=document.querySelector(".avatar__image").src;img.alt="P4 CSS-only local fixture";img.width=1000;host.append(img);await img.decode();const r=img.getBoundingClientRect();return {width:r.width,container:host.clientWidth,natural:img.naturalWidth,fixture:true}')
      assert.ok(data.imageFixture.natural>0);assert.ok(data.imageFixture.width<=data.imageFixture.container+1);await noOverflow()
      await snapshot('p4-390-long-content-grid')
      return data
    })
    await check('A-08',async()=>{
      await metric(320,568)
      const conversation=await noOverflow(),targets=await touch(),g=await geometry()
      assert.ok(g.composer.bottom<=568+1)
      await snapshot('p4-320-conversation-grid')
      await click('.phone-menu-button')
      const drawer=await noOverflow(),drawerTargets=await touch()
      await snapshot('p4-320-drawer-grid')
      await click('.phone-drawer-close')
      await click('.phone-menu-button');await click('.sidebar__new')
      const empty=await noOverflow(),emptyTargets=await touch()
      await snapshot('p4-320-empty-grid')
      return {conversation,drawer,empty,targets,drawerTargets,emptyTargets,g}
    })
    await check('breakpoint-720-721-768',async()=>{
      const samples=[]
      for(const width of [720,721,768]){await metric(width,860);samples.push(await evaluate('return {width:innerWidth,menu:!!document.querySelector(".phone-menu-button"),sidebar:getComputedStyle(document.querySelector(".sidebar")).position}'))}
      assert.equal(samples[0].menu,true);assert.equal(samples[1].menu,false);assert.equal(samples[2].menu,false)
      return {samples}
    })
    // A-09 is retained in the independent strict desktop capture receipt; never overwrite its raw attempt.
    checks.push({id:'A-09',status:'EXTERNAL',evidence:'p4-desktop-forensics; strict cross-build bitmap comparisons'})
  } catch(error) { errors.push({ stage:current,error:error.stack });progress('error: '+error.stack);if(loaded&&phone&&!phone.isDestroyed())try{await snapshot('p4-failure')}catch{} }
  finally {
    clearTimeout(watchdog)
    phone?.destroy()
    if(service)try{await service.control({action:'disable'})}catch(error){errors.push(String(error))}
    const result={status:errors.length||checks.some(c=>c.status==='FAIL')?'FAIL':'PASS',recorded:new Date().toISOString(),environment:{electron:process.versions.electron,chromium:process.versions.chrome,noPreload:true,nodeIntegration:false,isolatedUserData:true,deviceScaleFactor:3},checks,screenshots,errors,humanGate:'H-10 pending real Android keyboard and back gesture; emulation is not substituted'}
    fs.writeFileSync(config.receipt,JSON.stringify(result,null,2)+'\n')
    app.exit(result.status==='PASS'?0:1)
  }
}
