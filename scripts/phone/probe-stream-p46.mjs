#!/usr/bin/env node
/** P3: real TCP/SSE + Chromium EventSource, production IPC/preload/chat/sinks/store.
 * Isolated userData; only the model download body and one approval tool are fixtures.
 */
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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-phone-p46-stream-'))
const receipt = path.join(temp, 'result.json'), userData = path.join(temp, 'userData')
const esbuild = require(path.join(root, 'node_modules/.pnpm', fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('esbuild@')), 'node_modules/esbuild'))
let child
try {
  fs.mkdirSync(userData)
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ provider: 'mock', memory: { enabled: false, autoExtract: false }, bridge: { enabled: false }, permission: { mode: 'approve' } }))
  const source = file => JSON.stringify(path.join(root, file).replaceAll('\\', '/'))
  const entry = path.join(temp, 'entry.ts'), bundle = path.join(temp, 'server.cjs')
  const exports = [
    ['registerIpcHandlers', 'src/main/ipc/index.ts'], ['phoneService', 'src/main/features/phone/service.ts'],
    ['settingsStore', 'src/main/features/settings/settingsStore.ts'], ['dispatch, registry', 'src/main/features/phone/registry.ts'],
    ['phoneSse', 'src/main/features/phone/sse.ts'], ['IPC', 'src/shared/ipc.ts'],
    ['broadcastToWindows', 'src/main/features/qq/bridge.ts'], ['startEmbeddingBackfill, waitForEmbeddingBackfill', 'src/main/features/rag/embedPendings.ts'],
    ['memoryService', 'src/main/features/rag/index.ts'], ['registerTool, listDefinitions', 'src/main/features/tools/registry.ts'],
    ['registerBuiltinTools', 'src/main/features/tools/builtin.ts'], ['chatService', 'src/main/features/chat/chatService.ts']
  ]
  fs.writeFileSync(entry, exports.map(([names, file]) => 'export { ' + names + ' } from ' + source(file)).join('\n'))
  await esbuild.build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], alias: { '@shared': path.join(root, 'src/shared') }, define: { __dirname: JSON.stringify(path.join(root, 'out/main')) }, logLevel: 'silent' })
  // The actual renderer store is exercised without adding production debug globals.
  const storeEntry = path.join(temp, 'store.ts'), storeBundle = path.join(temp, 'store.js')
  fs.writeFileSync(storeEntry, 'import { useChatStore } from ' + source('src/renderer/src/features/chat/store.ts') + '; window.p3Store = useChatStore; useChatStore.subscribe(s=>{const b=s.sessions.find(v=>v.id===s.activeId);document.getElementById("messages").textContent=JSON.stringify(b?.messages??[])}); window.p3Ready = useChatStore.getState().init();')
  await esbuild.build({ entryPoints: [storeEntry], outfile: storeBundle, bundle: true, platform: 'browser', format: 'iife', alias: { '@shared': path.join(root, 'src/shared') }, logLevel: 'silent' })
  const html = path.join(temp, 'desktop.html')
  fs.writeFileSync(html, '<!doctype html><body><pre id="messages"></pre><script src="store.js"></script>')
  const runner = path.join(temp, 'runner.cjs')
  fs.writeFileSync(runner, 'const config = ' + JSON.stringify({ root, evidence, userData, receipt, bundle, html }) + ';\n(' + run.toString() + ')(config)')
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  child = spawn(require('electron'), [runner], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', b => { output = (output + b).slice(-14000) })
  const timer = setTimeout(() => child.kill(), 150000)
  child.stdout.on('data', b => process.stdout.write(b))
  child.stderr.on('data', b => process.stderr.write(b))
  const exit = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done) })
  clearTimeout(timer)
  assert.ok(fs.existsSync(receipt), 'Electron exited without receipt: ' + exit + ' ' + output)
  const result = JSON.parse(fs.readFileSync(receipt, 'utf8'))
  const dest = path.join(evidence, 'p46-stream.json')
  if (fs.existsSync(dest)) fs.copyFileSync(dest, dest + '.attempt-' + Date.now(), fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(dest, JSON.stringify({ ...result, exit }, null, 2) + '\n')
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = result.status === 'PASS' && exit === 0 ? 0 : 1
} finally {
  if (child && child.exitCode === null) child.kill()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
}

async function run(config) {
  const { app, BrowserWindow } = require('electron')
  const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
  app.setPath('userData', config.userData); app.setAppPath(config.root)
  app.commandLine.appendSwitch('disable-http-cache')
  const checks = [], errors = [], requests = [], headers = [], rawEvents = []
  let service, desktop, phone, mod, current = 'setup'
  const evaluate = (win, body) => Promise.race([win.webContents.executeJavaScript('(async()=>{' + body + '})()'), new Promise((_, reject) => { const t=setTimeout(()=>reject(Error('Evaluation timeout in '+current+': '+body.slice(0,120))),15000); t.unref() })])
  const until = async (work, label, milliseconds = 15000) => {
    const end = Date.now() + milliseconds
    while (Date.now() < end) { if (await work()) return; await new Promise(done => setTimeout(done, 30)) }
    throw Error('Timeout: ' + label)
  }
  const wait = (win, expression, milliseconds) => until(() => evaluate(win, 'return !!(' + expression + ')'), expression, milliseconds)
  const record = async (id, work) => { current = id; console.log('START '+id); const detail = await work(); checks.push({ id, status: 'PASS', ...detail }); console.log('PASS '+id) }
  const wire = async win => evaluate(win, 
    'window.events=[];window.unsubs=[];' +
    'for(const [group,method,channel] of ' + JSON.stringify([
      ['chat','onDelta','chat:delta'],['chat','onReasoning','chat:reasoning'],['chat','onTool','chat:tool'],
      ['chat','onApproval','chat:approval'],['chat','onDone','chat:done'],['chat','onError','chat:error'],
      ['memory','onModelProgress','memory:model-progress'],['story','onEmbeddingProgress','story:embedding-progress'],['qq','onEvent','qq:event']
    ]) + ')window.unsubs.push(window.nahida[group][method](payload=>window.events.push({channel,payload})));')
  const events = win => evaluate(win, 'return window.events')
  const count = (list, channel, id) => list.filter(e => e.channel === channel && (!id || e.payload.sessionId === id))
  const stage = label => { current=label; console.log('STAGE '+label); fs.writeFileSync(path.join(config.userData,'p3-stage.txt'),label) }
  stage('waiting-app-ready')
  try {
    await app.whenReady(); stage('load-production-bundle')
    mod = require(config.bundle); service = mod.phoneService
    stage('register-handlers'); mod.registerBuiltinTools(); mod.registerIpcHandlers(); stage('seed-session')
    const b = await mod.dispatch(mod.IPC.chatCreate, [{ title: 'P3 desktop B', mode: 'chat' }])
    desktop = new BrowserWindow({ show: false, webPreferences: { preload: path.join(config.root, 'out/preload/index.js'), additionalArguments:['--nahida-theme=dark'], contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } })
    stage('desktop-load'); await desktop.loadFile(config.html); stage('desktop-store-init')
    await evaluate(desktop, 'await window.p3Ready')
    await wire(desktop)
    const beforeB = await evaluate(desktop, 'return {store:JSON.stringify(window.p3Store.getState().sessions.find(s=>s.id===' + JSON.stringify(b.id) + ')),dom:document.getElementById("messages").textContent}')
    stage('phone-enable')
    const enabled = await evaluate(desktop, 'return window.nahida.phone.control({action:"enable"})')
    const base = 'http://127.0.0.1:' + enabled.port + '/'
    stage('phone-pair')
    const paired = await (await fetch(base + 'api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base.slice(0,-1) }, body: JSON.stringify({ code: enabled.pairingCode, name: 'P3 browser' }) })).json()
    assert.ok(paired.token)
    stage('phone-create-window')
    phone = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } })
    await phone.loadURL('about:blank')
    stage('phone-cdp-network')
    phone.webContents.debugger.attach('1.3')
    await Promise.race([phone.webContents.debugger.sendCommand('Network.enable'),new Promise((_,reject)=>setTimeout(()=>reject(Error('Network.enable timed out')),5000))])
    phone.webContents.debugger.on('message', (_e, method, value) => {
      if (method === 'Network.requestWillBeSent') {
        const url = new URL(value.request.url)
        if (url.pathname.startsWith('/api/')) requests.push({ path: url.pathname, hasTokenInUrl: url.href.includes(paired.token), time: Date.now() })
      }
      if (method === 'Network.responseReceived' && value.response.mimeType === 'text/event-stream') headers.push(value.response.headers)
      if (method === 'Network.eventSourceMessageReceived') rawEvents.push({ name: value.eventName, data: value.data, at: Date.now() })
    })
    stage('phone-load'); await phone.loadURL(base + '#t=' + paired.token); stage('phone-bootstrap')
    await wait(phone, 'window.__ncPhone?.streaming && document.querySelector(".sidebar")')
    await wire(phone)
    await until(() => mod.phoneSse.size === 1, 'phone SSE connection')
    const heartbeatStart = Date.now()
    let sessionA, first
    await record('A-02', async () => {
      sessionA = await evaluate(phone, 'return window.nahida.chat.createSession({title:"P3 phone A",mode:"chat"})')
      first = await evaluate(phone, 'return window.nahida.chat.send({sessionId:' + JSON.stringify(sessionA.id) + ',content:"P3 mobile hello"})')
      await wait(phone, 'window.events.filter(e=>e.channel==="chat:done" && e.payload.sessionId===' + JSON.stringify(sessionA.id) + ').length===1')
      const list = await events(phone), deltas = count(list, 'chat:delta', sessionA.id), done = count(list, 'chat:done', sessionA.id)
      assert.ok(deltas.length > 0); assert.equal(done.length, 1); assert.ok(done[0].payload.content)
      return { sessionId: sessionA.id, deltaCount: deltas.length, doneCount: done.length, reasoningCount: count(list,'chat:reasoning',sessionA.id).length, contentLength: done[0].payload.content.length }
    })
    await record('A-03', async () => {
      await wait(desktop, 'window.events.some(e=>e.channel==="chat:done" && e.payload.sessionId===' + JSON.stringify(sessionA.id) + ')')
      const d = await events(desktop), p = await events(phone)
      assert.deepEqual(count(d,'chat:delta',sessionA.id),count(p,'chat:delta',sessionA.id))
      assert.deepEqual(count(d,'chat:done',sessionA.id),count(p,'chat:done',sessionA.id))
      const history = await evaluate(desktop, 'return window.nahida.chat.listSessions()')
      assert.ok(history.find(s=>s.id===sessionA.id).messages.some(m=>m.role==='assistant'&&m.content))
      return { realPreload: true, desktopWindows: 1, phoneWindowsWithoutPreload: 1, sessionId: sessionA.id, deltaCount: count(d,'chat:delta',sessionA.id).length, doneCount: count(d,'chat:done',sessionA.id).length, historyPersisted: true }
    })
    await record('A-04', async () => {
      const p = await events(phone), deltas = count(p,'chat:delta',sessionA.id).map(e=>e.payload.delta).join(''), done = count(p,'chat:done',sessionA.id)[0].payload.content
      assert.equal(deltas, done)
      return { equal: true, characters: done.length }
    })
    await record('A-05', async () => {
      const after = await evaluate(desktop, 'return {store:JSON.stringify(window.p3Store.getState().sessions.find(s=>s.id===' + JSON.stringify(b.id) + ')),dom:document.getElementById("messages").textContent,activeId:window.p3Store.getState().activeId}')
      assert.equal(after.activeId,b.id); assert.equal(after.store,beforeB.store); assert.equal(after.dom,beforeB.dom)
      assert.ok(!after.store.includes('P3 mobile hello'))
      return { activeSession: b.id, sourceStoreAndDomUnchanged: true, scope: 'production chat store in isolated desktop witness, real preload subscriptions; no production debug hook' }
    })
    await record('P46-A06-active-remote-refresh', async () => {
      await evaluate(desktop,'await window.p3Store.getState().resync(); window.p3Store.getState().select('+JSON.stringify(sessionA.id)+')');
      const sent=await evaluate(phone,'return window.nahida.chat.send({sessionId:'+JSON.stringify(sessionA.id)+',content:"P46 remote refresh"})');
      await wait(desktop,'window.p3Store.getState().sessions.find(s=>s.id==='+JSON.stringify(sessionA.id)+').messages.some(m=>m.id==='+JSON.stringify(sent.assistantMessage.id)+' && !!m.content)');
      return {remoteMessageVisibleWithoutReload:true,sessionId:sessionA.id};
    })
    await record('A-06', async () => {
      let runs = 0
      mod.registerTool({ definition: { ...mod.listDefinitions().find(d=>d.name==='fs.list_dir'), readOnly: false }, run: async () => { runs++; return { ok: true, output: 'P3 approved fixture' } } })
      const agent = await evaluate(phone, 'return window.nahida.chat.createSession({title:"P3 approval",mode:"agent"})')
      await evaluate(phone, 'return window.nahida.chat.send({sessionId:' + JSON.stringify(agent.id) + ',content:"看看工作区"})')
      await wait(phone, 'window.events.some(e=>e.channel==="chat:approval" && e.payload.sessionId===' + JSON.stringify(agent.id) + ')')
      const ticket = count(await events(phone),'chat:approval',agent.id)[0].payload
      await wait(desktop, 'window.events.some(e=>e.channel==="chat:approval" && e.payload.requestId===' + JSON.stringify(ticket.requestId) + ')')
      assert.deepEqual(count(await events(desktop),'chat:approval',agent.id)[0].payload,ticket)
      assert.equal(runs,0)
      await evaluate(phone, 'return window.nahida.tools.respond({requestId:' + JSON.stringify(ticket.requestId) + ',approved:true,remember:false})')
      await wait(phone, 'window.events.some(e=>e.channel==="chat:done" && e.payload.sessionId===' + JSON.stringify(agent.id) + ')')
      assert.equal(runs,1)
      return { requestId: ticket.requestId, sessionId: agent.id, bothReceivedSameTicket: true, toolRuns: runs, done: true, fixture: 'only fs.list_dir body and readOnly metadata replaced to force approval; real permissionGate and tool.respond handler' }
    })
    await record('A-07', async () => {
      const s = await evaluate(phone, 'return window.nahida.chat.createSession({title:"P3 stop",mode:"chat"})')
      await evaluate(phone, 'return window.nahida.chat.send({sessionId:' + JSON.stringify(s.id) + ',content:"P3 stop stream"})')
      await wait(phone, 'window.events.some(e=>e.channel==="chat:delta" && e.payload.sessionId===' + JSON.stringify(s.id) + ')')
      await evaluate(phone, 'return window.nahida.chat.stop(' + JSON.stringify(s.id) + ')')
      await wait(phone, 'window.events.some(e=>e.channel==="chat:done" && e.payload.sessionId===' + JSON.stringify(s.id) + ')')
      const done = count(await events(phone),'chat:done',s.id)[0].payload
      assert.ok(done.content); assert.equal(mod.chatService.isGenerating(s.id),false)
      return { contentLength:done.content.length, generationReleased:true }
    })
    await record('A-09-desktop', async () => {
      const text = 'P0 desktop-off probe', baseline = []
      const off = await evaluate(desktop, 'return window.nahida.chat.createSession({title:"P3 baseline",mode:"chat"})')
      await mod.chatService.sendAwait({sessionId:off.id,content:text},{kind:'headless',senderId:null,isAlive:()=>true,canApprove:()=>false,delta:e=>baseline.push(e),reasoning:()=>{},tool:()=>{},presentApproval:()=>{},done:()=>{},fail:()=>{}})
      const s = await evaluate(desktop, 'return window.nahida.chat.createSession({title:"P3 desktop",mode:"chat"})')
      await evaluate(desktop, 'return window.nahida.chat.send({sessionId:' + JSON.stringify(s.id) + ',content:' + JSON.stringify(text) + '})')
      await wait(desktop,'window.events.some(e=>e.channel==="chat:done" && e.payload.sessionId===' + JSON.stringify(s.id) + ')')
      const d = count(await events(desktop),'chat:delta',s.id)
      assert.equal(d.length,baseline.length); assert.equal(count(await events(desktop),'chat:done',s.id).length,1)
      assert.equal(count(await events(phone),'chat:delta',s.id).length,d.length)
      const list=await events(desktop),round=list.filter(e=>e.payload.sessionId===s.id)
      const names=[...new Set(round.map(e=>e.channel))]
      const api=await evaluate(desktop,'const count=o=>Object.values(o).reduce((n,v)=>n+(typeof v==="function"?1:v&&typeof v==="object"?count(v):0),0);await window.nahida.app.info();await window.nahida.chat.listSessions();const off=window.nahida.chat.onDelta(()=>{});off();return {apiExposed:!!window.nahida,apiFunctionCount:count(window.nahida),initialTheme:window.nahida.initialTheme}')
      const snapshot={schemaVersion:2,recorded:new Date().toISOString(),phoneEnabled:true,phoneImplementationPresent:true,scope:'real Electron desktop preload and Chromium phone; comparable desktop projection of P0 fixture',desktop:{...api,invokeProbe:['app:info','chat:list'],subscriptionProbe:['chat:delta'],outcome:'done',doneCount:count(list,'chat:done',s.id).length,deltaCount:d.length,streamEventNames:names,payloadShapes:Object.fromEntries(names.map(name=>[name,[...new Set(round.filter(e=>e.channel===name).map(e=>Object.keys(e.payload).sort().join(',')))]])),generationReleased:!mod.chatService.isGenerating(s.id)},phone:{deltaCount:count(await events(phone),'chat:delta',sessionA.id).length,doneCount:count(await events(phone),'chat:done',sessionA.id).length,desktopHistoryVisible:true}}
      const original='phone-off.20261129T011103Z.before.txt',before=JSON.parse(fs.readFileSync(path.join(config.evidence,original),'utf8'))
      const invariantFields=before.comparison.unchangedFields.filter(field=>field!=='desktop.apiFunctionCount')
      const value=(object,field)=>field.split('.').reduce((v,key)=>v[key],object)
      const differences=invariantFields.filter(field=>JSON.stringify(value(before,field))!==JSON.stringify(value(snapshot,field)))
      assert.deepEqual(differences,[]);assert.equal(snapshot.desktop.apiFunctionCount,before.desktop.apiFunctionCount)
      snapshot.comparison={before:original,invariantFields:before.comparison.unchangedFields,unexpectedDifferences:differences,expectedChanges:[{field:'phoneEnabled',before:false,after:true}],implementationAlreadyPresentInP1Snapshot:true,phoneStreamingProven:true}
      const tag=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z')
      const file='phone-on.'+tag+'.after.txt';fs.writeFileSync(path.join(config.evidence,file),JSON.stringify(snapshot,null,2)+'\n',{flag:'wx'})
      return {baselineDeltaCount:baseline.length,desktopDeltaCount:d.length,noDuplicate:true,phoneReceivesDesktopLocalChat:true,enabledSnapshot:file,unexpectedSnapshotDifferences:differences}
    })
    await record('A-10', async () => {
      const d0 = await events(desktop), p0 = await events(phone)
      // Avoid a 570MB download: retain the real IPC handler/progress sender, replace only service I/O.
      const download = mod.memoryService.downloadModel
      try {
        mod.memoryService.downloadModel = async push => { push({phase:'downloading',file:'p3-fixture',ratio:0.5,receivedBytes:1,totalBytes:2}); throw Error('P3 offline fixture complete') }
        const r = await evaluate(phone,'return window.nahida.memory.downloadModel()')
        assert.equal(r.ok,false)
      } finally { mod.memoryService.downloadModel = download }
      const q = {id:'p3-feed',at:Date.now(),uin:'fixture',chatType:'private',chatId:'fixture',senderName:'P3',preview:'P3 global event',outcome:'received'}
      mod.broadcastToWindows(mod.IPC.qqEvent,q)
      mod.startEmbeddingBackfill(); await mod.waitForEmbeddingBackfill()
      await wait(phone,'window.events.some(e=>e.channel==="qq:event") && window.events.some(e=>e.channel==="story:embedding-progress") && window.events.some(e=>e.channel==="memory:model-progress")')
      await new Promise(done=>setTimeout(done,100))
      const d = (await events(desktop)).slice(d0.length), p = (await events(phone)).slice(p0.length)
      const rows = ['memory:model-progress','story:embedding-progress','qq:event'].map(channel=>({channel,desktop:count(d,channel).length,phone:count(p,channel).length,globalShape:count(p,channel).every(e=>!('sessionId' in e.payload))}))
      for(const row of rows){assert.ok(row.phone>=1);assert.equal(row.desktop,row.phone);assert.equal(row.globalShape,true)}
      assert.equal(rows.find(r=>r.channel==='qq:event').desktop,1)
      assert.deepEqual(count(p,'qq:event')[0].payload,q)
      return {rows,desktopNotDuplicated:true,downloadFixture:'real memory.downloadModel IPC; service download body emits progress then fails offline; no network/model install',story:'real startEmbeddingBackfill producer -> registered broadcast callback',qq:'production broadcastToWindows entry; no QQ network needed'}
    })
    await record('A-01', async () => {
      await until(()=>rawEvents.some(e=>e.name==='ping'),'Chromium EventSource heartbeat',Math.max(1,20000-(Date.now()-heartbeatStart)))
      assert.ok(headers.length)
      const h=Object.fromEntries(Object.entries(headers[0]).map(([k,v])=>[k.toLowerCase(),v]))
      assert.ok(h['content-type'].includes('text/event-stream'));assert.equal(h['cache-control'],'no-store');assert.equal(h['x-accel-buffering'],'no')
      assert.ok(rawEvents.find(e=>e.name==='ping').at-heartbeatStart<=20000)
      assert.ok(requests.every(r=>!r.hasTokenInUrl))
      return {headers:h,pingCount:rawEvents.filter(e=>e.name==='ping').length,pingMilliseconds:rawEvents.find(e=>e.name==='ping').at-heartbeatStart,tokenAbsentFromRequestUrls:true}
    })
    await record('reconnect', async () => {
      const before=requests.filter(r=>r.path==='/api/ticket').length
      mod.phoneSse.disconnect()
      await until(()=>requests.filter(r=>r.path==='/api/ticket').length>before && mod.phoneSse.size===1,'fresh ticket reconnect',6000)
      const q={id:'reconnected',at:Date.now(),uin:'fixture',chatType:'private',chatId:'fixture',senderName:'P3',preview:'reconnected',outcome:'received'}
      mod.broadcastToWindows(mod.IPC.qqEvent,q)
      await wait(phone,'window.events.some(e=>e.payload.id==="reconnected")')
      return {freshTicket:true,eventAfterReconnect:true}
    })
    await record('A-08', async () => {
      const at=Date.now()
      await evaluate(desktop,'return window.nahida.phone.control({action:"revoke",id:'+JSON.stringify(paired.device.id)+'})')
      assert.equal(mod.phoneSse.size,0)
      await wait(phone,'!!document.querySelector("[data-phone-pairing]") && !sessionStorage.getItem("nc.phone.token")',5000)
      assert.equal(await evaluate(phone,'return sessionStorage.getItem("nc.phone.token")'),null)
      return {serverCloseMilliseconds:Date.now()-at,serverConnections:mod.phoneSse.size,pairingScreen:true,tokenCleared:true}
    })
  } catch(error) { errors.push({check:current,message:String(error?.stack??error).replace(/[a-f0-9]{64}/g,'[redacted]')}) }
  finally {
    if(mod)mod.phoneSse.disconnect()
    if(service)await service.stop().catch(e=>errors.push({check:'cleanup',message:String(e)}))
    for(const win of [phone,desktop])if(win&&!win.isDestroyed())win.destroy()
    const result={status:errors.length===0&&checks.length===12?'PASS':'FAIL',recorded:new Date().toISOString(),checks,errors,scope:'isolated real Electron + desktop preload + Chromium phone without preload + real TCP and EventSource; no live user data or external model',connectionsAfterStop:mod?.phoneSse.size??null}
    fs.writeFileSync(config.receipt,JSON.stringify(result,null,2)+'\n')
    app.exit(result.status==='PASS'?0:1)
  }
}