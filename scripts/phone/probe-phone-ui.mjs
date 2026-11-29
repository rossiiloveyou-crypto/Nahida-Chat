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
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-phone-p2-'))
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
  fs.writeFileSync(runner, 'const config = ' + JSON.stringify({ root, evidence, userData, receipt, bundle, html, matrix: matrix.channels }) + ';\n(' + run.toString() + ')(config)')
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE
  child = spawn(require('electron'), [runner], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', bytes => { output = (output + bytes).slice(-12000) })
  const timer = setTimeout(() => child.kill(), 120000)
  const exit = await new Promise((done, fail) => { child.once('error', fail); child.once('close', done) })
  clearTimeout(timer)
  assert.ok(fs.existsSync(receipt), 'Electron exited without receipt (' + exit + ') ' + output)
  const result = JSON.parse(fs.readFileSync(receipt, 'utf8'))
  const previous = path.join(evidence, 'p2-ui.json')
  if (fs.existsSync(previous)) fs.copyFileSync(previous, previous + '.attempt-' + Date.now(), fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(path.join(evidence, 'p2-ui.json'), JSON.stringify({ ...result, exit }, null, 2) + '\n')
  console.log(JSON.stringify(result, null, 2))
  process.exitCode = result.status === 'PASS' && exit === 0 ? 0 : 1
} finally {
  if (child && child.exitCode === null) child.kill()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 })
}

async function run(config) {
  const { app, BrowserWindow, safeStorage } = require('electron')
  const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
  const { createHash } = require('node:crypto')
  app.setPath('userData', config.userData)
  app.setAppPath(config.root)
  app.commandLine.appendSwitch('disable-http-cache')
  app.commandLine.appendSwitch('force-device-scale-factor', '1')
  const results = [], errors = [], screenshots = []
  let service, desktop, phone, pairing, stale
  const check = async (id, work) => { const detail = await work(); results.push({ id, ...(detail ?? {}), status: 'PASS' }) }
  const evaluate = (window, body) => window.webContents.executeJavaScript('(async () => {' + body + '})()')
  const wait = async (window, expression) => {
    const end = Date.now() + 12000
    while (Date.now() < end) {
      if (await evaluate(window, 'return !!(' + expression + ')')) return
      await new Promise(done => setTimeout(done, 30))
    }
    throw Error('Browser condition timed out: ' + expression)
  }
  const makePhone = () => {
    const window = new BrowserWindow({ show: false, width: 1280, height: 860, useContentSize: true, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } })
    window.setContentSize(1280, 860)
    window.webContents.setZoomFactor(1)
    window.showInactive()
    window.webContents.on('render-process-gone', (_, detail) => errors.push('render-process-gone:' + detail.reason))
    window.webContents.on('console-message', (_event, level, message) => { if (level >= 3 && !message.includes('favicon')) errors.push(message.replace(/[a-f0-9]{64}/g, '[credential]')) })
    return window
  }
  const snap = async (window, name) => {
    await evaluate(window, 'await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')
    const image = await window.webContents.capturePage()
    assert.deepEqual(image.getSize(), { width: 1280, height: 860 })
    const bytes = image.toPNG(), file = path.join(config.evidence, name + '.png')
    fs.writeFileSync(file, bytes)
    const geometry = await evaluate(window, 'return [...document.querySelectorAll("[data-ui-target], [data-ui-region]")].map(el=>{const r=el.getBoundingClientRect();return {label:el.dataset.uiTarget??el.dataset.uiRegion,x:r.x,y:r.y,width:r.width,height:r.height}})')
    screenshots.push({ name, file, sha256: createHash('sha256').update(bytes).digest('hex'), size: image.getSize(), geometry })
  }
  try {
    await app.whenReady()
    const mod = require(config.bundle)
    service = mod.phoneService
    mod.registerIpcHandlers()
    // A nonempty host secret makes the outbound scan meaningful.
    mod.settingsStore.saveProfile({ name: 'P2 key witness', provider: 'openai', baseUrl: 'https://invalid.example', apiKey: 'p2-fixture-secret-do-not-export', models: ['fixture'], defaultModel: 'fixture', temperature: 1, modelOptions: {} })
    const seeded = await mod.dispatch(mod.IPC.chatCreate, [{ title: 'P2 isolated witness' }])
    assert.ok(seeded.id)
    desktop = new BrowserWindow({ show: false, webPreferences: { preload: path.join(config.root, 'out/preload/index.js'), contextIsolation: true, nodeIntegration: false } })
    await desktop.loadFile(config.html)
    await wait(desktop, 'window.nahida?.phone')
    const enabled = await evaluate(desktop, 'return window.nahida.phone.control({action:"enable"})')
    const status = await evaluate(desktop, 'return window.nahida.phone.status()')
    assert.equal(status.port, enabled.port); assert.ok(status.port > 0)
    const base = 'http://127.0.0.1:' + status.port + '/'
    const initial = await fetch(base, { cache: 'no-store' })
    assert.equal(initial.headers.get('cache-control'), 'no-store')
    const csp = initial.headers.get('content-security-policy')
    const pairedResponse = await fetch(base + 'api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: status.pairingCode, name: 'P2 isolated browser' }) })
    assert.equal(pairedResponse.status, 200)
    const paired = await pairedResponse.json()
    phone = makePhone()
    await phone.loadURL(base + '?grid=1#t=' + paired.token)
    await check('A-01', async () => {
      await wait(phone, 'document.querySelector(".sidebar") && document.querySelector("#root").childElementCount && window.__ncPhone?.transport === "http"')
      const result = await evaluate(phone, 'return { api:!!window.nahida, flag:window.__ncPhone, hash:location.hash, node:typeof require, electron:typeof process, preference:matchMedia("(prefers-color-scheme: dark)").matches, theme:window.nahida.initialTheme }')
      const preferences = phone.webContents.getLastWebPreferences()
      assert.equal(preferences.contextIsolation, true); assert.equal(preferences.nodeIntegration, false); assert.ok(!preferences.preload)
      assert.equal(result.api, true); assert.equal(result.flag.streaming, false)
      assert.equal(result.node, 'undefined'); assert.equal(result.electron, 'undefined')
      assert.ok(!result.hash.includes('t=') && !result.hash.includes(paired.token))
      assert.equal(result.theme, result.preference ? 'dark' : 'light')
      return { sidebar: true, preload: false, nodeIntegration: false, contextIsolation: true, hashRemoved: true, noStore: true, csp }
    })
    await check('A-02', async () => {
      const before = await evaluate(desktop, 'return (await window.nahida.chat.listSessions()).map(s=>s.id).sort()')
      const at = Date.now()
      const ids = await evaluate(phone, 'return (await window.nahida.chat.listSessions()).map(s=>s.id).sort()')
      const after = await evaluate(desktop, 'return (await window.nahida.chat.listSessions()).map(s=>s.id).sort()')
      assert.deepEqual(ids, before); assert.deepEqual(ids, after); assert.ok(Date.now() - at < 1000)
      assert.ok(ids.includes(seeded.id))
      return { ids, sampledMilliseconds: Date.now() - at, realDesktopIpc: true }
    })
    await check('A-03', async () => {
      const settings = await evaluate(phone, 'return window.nahida.settings.get()')
      const serialized = JSON.stringify(settings)
      assert.doesNotMatch(serialized, /"apiKey":"[^"]+|apiKeyEnc|p2-fixture-secret/)
      assert.equal(mod.settingsStore.listProfiles().profiles.find(p => p.name === 'P2 key witness').apiKey, 'p2-fixture-secret-do-not-export')
      return { nonemptyHostSecret: true, nonemptyApiKeys: 0, encryptedKeyFields: 0, encryptionAvailable: safeStorage.isEncryptionAvailable() }
    })
    await check('A-04', async () => {
      const original = mod.settingsStore.get().appearance.theme
      try {
        await evaluate(phone, 'return window.nahida.settings.save({appearance:{theme:"dark"}})')
        assert.equal(mod.settingsStore.get().appearance.theme, 'dark')
        const disk = JSON.parse(fs.readFileSync(path.join(config.userData, 'settings.json'), 'utf8'))
        assert.equal(disk.appearance.theme, 'dark')
      } finally { await evaluate(phone, 'return window.nahida.settings.save({appearance:{theme:' + JSON.stringify(original) + '}})') }
      assert.equal(mod.settingsStore.get().appearance.theme, original)
      assert.equal(JSON.parse(fs.readFileSync(path.join(config.userData, 'settings.json'), 'utf8')).appearance.theme, original)
      return { disk: true, restored: true }
    })
    await check('A-05', async () => {
      const items = []
      for (const [method, channel] of [['wipe.preview', 'wipe:preview'], ['workspaces.pickDirectory', 'workspace:pick-directory'], ['transfer.pickImport', 'transfer:pick-import']]) {
        const result = await evaluate(phone, 'try { await window.nahida.' + method + '(); return {ok:true} } catch(e) { return {name:e.name,reason:e.reason,channel:e.channel,status:e.status} }')
        assert.equal(result.name, 'PhoneUnsupportedError'); assert.equal(result.channel, channel); assert.equal(result.status, 403)
        assert.ok(result.reason.length)
        const matrixRow = config.matrix.find(row => row.channel === channel)
        assert.ok(matrixRow)
        assert.equal(result.reason, [matrixRow.keyword, matrixRow.reason].filter(Boolean).join(': '))
        items.push({ method, channel, reason: result.reason, matrixReason: matrixRow.reason ?? matrixRow.exposureReason ?? null })
      }
      return { items }
    })
    await check('subscriptions', async () => {
      const result = await evaluate(phone, 'const subscriptions=[...Object.entries(window.nahida.chat).filter(([key])=>key.startsWith("on")).map(([,fn])=>fn),window.nahida.qq.onEvent,window.nahida.memory.onModelProgress,window.nahida.story.onEmbeddingProgress];let called=0;for(const subscribe of subscriptions){const off=subscribe(()=>called++);if(typeof off!=="function")throw Error("missing unsubscribe");off();off()} return {count:subscriptions.length,called}')
      assert.deepEqual(result, { count: 9, called: 0 })
      return result
    })
    await check('A-08', async () => {
      const result = await evaluate(phone, 'return {local:localStorage.length,session:Object.keys(sessionStorage),cookies:document.cookie}')
      assert.deepEqual(result, { local: 0, session: ['nc.phone.token'], cookies: '' })
      return result
    })
    await wait(phone, 'document.documentElement.dataset.uiReady === "/chat"')
    await snap(phone, 'p2-phone-chat-grid')
    await check('A-06', async () => {
      pairing = makePhone()
      await pairing.loadURL(base)
      await wait(pairing, 'document.querySelector("#nc-phone-code")')
      const clean = await evaluate(pairing, 'return {sidebar:!!document.querySelector(".sidebar"),react:Object.keys(document.querySelector("#root")).some(k=>k.startsWith("__react")),local:localStorage.length,session:Object.keys(sessionStorage)}')
      assert.deepEqual(clean, { sidebar: false, react: false, local: 0, session: [] })
      const code = service.status().pairingCode
      const wrong = code === '000000' ? '111111' : '000000'
      await evaluate(pairing, 'document.querySelector("#nc-phone-code").value=' + JSON.stringify(wrong) + ';document.querySelector("form").requestSubmit()')
      await wait(pairing, 'document.querySelector("[role=alert]").textContent === "配对码无效或已过期"')
      assert.equal(await evaluate(pairing, 'return !!document.querySelector(".sidebar")'), false)
      await snap(pairing, 'p2-phone-pairing-error')
      // Screenshot-only overlay: copy the shipped GridOverlay markup; never mount React on the pairing page.
      const grid = await evaluate(phone, 'return document.querySelector(".ui-grid").outerHTML')
      await evaluate(pairing, 'const template=document.createElement("template");template.innerHTML=' + JSON.stringify(grid) + ';const overlay=template.content.firstElementChild;overlay.querySelectorAll(".ui-grid__region,.ui-grid__target").forEach(el=>el.remove());document.body.append(overlay)')
      await snap(pairing, 'p2-phone-pairing-grid')
      await evaluate(pairing, 'document.querySelector(".ui-grid").remove()')
      // Correct pairing through the real DOM must store the token, reload and mount.
      await evaluate(pairing, 'document.querySelector("#nc-phone-code").value=' + JSON.stringify(code) + ';document.querySelector("#nc-phone-name").value="P2 form witness";document.querySelector("form").requestSubmit()')
      await wait(pairing, '!!document.querySelector(".sidebar")')
      assert.equal(await evaluate(pairing, 'return Object.keys(sessionStorage).join()'), 'nc.phone.token')
      pairing.destroy(); pairing = null
      return { noReactBeforePairing: true, wrongCode: true, formSuccessAndReload: true }
    })
    await check('A-07', async () => {
      await evaluate(desktop, 'return window.nahida.phone.control({action:"revoke",id:' + JSON.stringify(paired.device.id) + '})')
      const result = await evaluate(phone, 'try { await window.nahida.chat.listSessions(); return {ok:true} } catch(e) {return {name:e.name,status:e.status,token:sessionStorage.getItem("nc.phone.token")}}')
      assert.deepEqual(result, { name: 'PhoneUnauthorizedError', status: 401, token: null })
      await wait(phone, '!!document.querySelector("#nc-phone-code") && !document.querySelector(".sidebar")')
      return { error: result.name, cleared: true, businessUnmounted: true }
    })
    await check('stale-token', async () => {
      stale = makePhone()
      await stale.loadURL(base + '#t=' + paired.token)
      await wait(stale, '!!document.querySelector("#nc-phone-code")')
      const result = await evaluate(stale, 'return {sidebar:!!document.querySelector(".sidebar"),token:sessionStorage.getItem("nc.phone.token"),hash:location.hash,react:Object.keys(document.querySelector("#root")).some(k=>k.startsWith("__react"))}')
      assert.deepEqual(result, { sidebar: false, token: null, hash: '', react: false })
      return { neverMountedBusiness: true, hashRemoved: true }
    })
    // Exercise the real server limiter, without substituting fetch or handlers.
    await check('429', async () => {
      const current = service.status()
      const response = await fetch(base + 'api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: current.pairingCode, name: 'P2 rate witness' }) })
      assert.equal(response.status, 200)
      const fresh = await response.json()
      await evaluate(phone, 'sessionStorage.setItem("nc.phone.token",' + JSON.stringify(fresh.token) + ')')
      const result = await evaluate(phone, 'for(let i=0;i<260;i++){try {await window.nahida.chat.listSessions()}catch(e){return {name:e.name,status:e.status,retryAfter:e.retryAfter,tokenPresent:!!sessionStorage.getItem("nc.phone.token")}}}throw Error("limiter not reached")')
      assert.equal(result.name, 'PhoneRateLimitError'); assert.equal(result.status, 429); assert.equal(result.tokenPresent, true)
      assert.equal(result.retryAfter, null) // P1 limiter currently supplies no Retry-After header.
      return result
    })
    assert.deepEqual(errors, [], 'browser console errors')
    await service.stop()
    const artifacts = ['src/renderer/src/main.tsx', 'src/renderer/src/phone/nahida-web.ts', 'src/renderer/src/phone/pairing.ts', 'scripts/phone/probe-phone-ui.mjs', 'out/renderer/index.html'].map(file => ({ file, sha256: createHash('sha256').update(fs.readFileSync(path.join(config.root, file))).digest('hex') }))
    fs.writeFileSync(config.receipt, JSON.stringify({ status: 'PASS', recorded: new Date().toISOString(), electron: process.versions.electron, chrome: process.versions.chrome, userDataIsolated: true, results, browserErrors: errors, screenshots, artifacts }, null, 2))
    for (const window of BrowserWindow.getAllWindows()) window.destroy()
    app.exit(0)
  } catch (error) {
    if (service) await service.stop().catch(() => {})
    fs.writeFileSync(config.receipt, JSON.stringify({ status: 'FAIL', error: error.stack, results, browserErrors: errors, screenshots }, null, 2))
    for (const window of BrowserWindow.getAllWindows()) window.destroy()
    app.exit(1)
  }
}
