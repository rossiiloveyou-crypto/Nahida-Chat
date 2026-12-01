#!/usr/bin/env node
/** A-06 source-bound function boundary probe. No UI, Electron, HTTP or real IPC runs. */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const ts = require('typescript')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = path.resolve(root, '../DOC/agent--ST桥接重构/task-手机连接/baseline/p45-confirmations.json')
const hash = text => createHash('sha256').update(text).digest('hex')
const settings = 'src/renderer/src/features/settings/'
const specs = [
  { id: 'chat.deleteSession', file: 'src/renderer/src/features/chat/store.ts', name: 'removeSession', args: ['session-fixture'], target: 'chat.deleteSession' },
  { id: 'memory.deleteUser', file: settings + 'sections/MemorySection.tsx', name: 'runDeleteUser', args: [], target: 'memory.deleteUser' },
  { id: 'memory.deletePersona', file: settings + 'sections/MemorySection.tsx', name: 'runDeletePersona', args: [{ personaId: 'persona-fixture', memoryCount: 2, historyCount: 3 }], target: 'memory.deletePersona' },
  { id: 'story.delete', file: settings + 'sections/StoriesSection.tsx', name: 'removeStory', args: [], target: 'story.remove' },
  { id: 'qq.unload', file: settings + 'useQq.ts', name: 'unload', helpers: ['run'], args: [424242], target: 'qq.unload' },
  { id: 'qq.unload.button', file: settings + 'sections/QqSection.tsx', name: 'onClick:qq.unload', helpers: [{ file: settings + 'useQq.ts', name: 'run' }, { file: settings + 'useQq.ts', name: 'unload' }], setup: '\nconst qq = { unload: (...args) => track(unload(...args)) };', args: [], target: 'qq.unload' },
  { id: 'bridge.stopSt', file: settings + 'sections/BridgeSection.tsx', name: 'runAction', args: ['stopSt'], target: 'bridge.stopSt' }
]
const loaded = new Map()
function load(file) {
  if (!loaded.has(file)) {
    const bytes = fs.readFileSync(path.join(root, file))
    const text = bytes.toString('utf8')
    const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    assert.equal(ast.parseDiagnostics.length, 0, 'source parse diagnostics: ' + file)
    loaded.set(file, { text, ast, hash: hash(bytes) })
  }
  return loaded.get(file)
}
function extract(file, name) {
  const source = load(file)
  const matches = []
  function visit(node) {
    if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.name?.getText(source.ast) === name) {
      let fn = node.initializer
      // Keep the entire callback, including guards and confirm; never select only the API call.
      if (fn && ts.isCallExpression(fn) && fn.expression.getText(source.ast) === 'useCallback') fn = fn.arguments[0]
      if (fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) matches.push(fn)
    }
    if (name === 'onClick:qq.unload' && ts.isJsxAttribute(node) && node.name.getText(source.ast) === 'onClick' && node.initializer && ts.isJsxExpression(node.initializer)) {
      const fn = node.initializer.expression
      if (fn && ts.isArrowFunction(fn)) {
        let callsUnload = false
        const inspect = child => { if (ts.isCallExpression(child) && child.expression.getText(source.ast) === 'qq.unload') callsUnload = true; ts.forEachChild(child, inspect) }
        inspect(fn)
        if (callsUnload) matches.push(fn)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source.ast)
  assert.equal(matches.length, 1, 'unique complete function: ' + file + ':' + name)
  const node = matches[0]
  const text = node.getText(source.ast)
  const start = source.ast.getLineAndCharacterOfPosition(node.getStart(source.ast))
  const end = source.ast.getLineAndCharacterOfPosition(node.end)
  return { file, fileSha256: source.hash, name, text, sha256: hash(text), startLine: start.line + 1, endLine: end.line + 1, astKind: ts.SyntaxKind[node.kind] }
}
function fixture(transport, accepted) {
  const persona = { personaId: 'persona-fixture', memoryCount: 2, historyCount: 3 }
  const state = {
    sessions: [{ id: 'session-fixture', title: 'fixture', messages: [] }], activeId: 'session-fixture',
    selected: { userId: 'user-fixture', label: 'Fixture User', personas: [persona] },
    meta: { storyId: 'story-fixture', title: 'Fixture Story' }, stories: [{ storyId: 'story-fixture' }],
    selectedId: 'story-fixture', profile: 'fixture profile', memories: [{ id: 'memory-fixture' }],
    entries: [{ id: 'entry-fixture' }], history: [{ id: 'history-fixture' }], openPersona: persona.personaId,
    report: { users: ['user-fixture'] }, busy: false, notice: 'unchanged', status: 'unchanged', error: null,
    pending: null, actionError: null, health: { stRunning: true, busy: false },
    processes: [{ pid: 424242, injected: true }], alive: { current: true },
    draft: { stRoot: 'fixture-st-root', cardName: 'fixture-card', port: '18080', nodePath: '', generateTimeoutMs: '120' }
  }
  const confirmations = [], ipc = [], effects = []
  const api = prefix => new Proxy(() => {}, {
    get: (_, key) => api(prefix ? prefix + '.' + String(key) : String(key)),
    apply: (_, _this, args) => {
      ipc.push({ method: prefix, args: structuredClone(args) })
      // All API access is local spying; even the positive control has no external side effect.
      if (prefix === 'story.remove') return Promise.resolve({ ok: true, receipt: { backupPath: 'fixture-only' } })
      return Promise.resolve({ stRunning: false, busy: false })
    }
  })
  const env = {
    ...state,
    window: { confirm: message => { confirmations.push(String(message)); return accepted }, nahida: api(''), ...(transport === 'http' ? { __ncPhone: { transport: 'http' } } : {}) },
    get: () => state,
    set: patch => { effects.push('set'); Object.assign(state, typeof patch === 'function' ? patch(state) : patch) },
    messageOf: cause => cause instanceof Error ? cause.message : String(cause)
  }
  for (const key of Object.keys(state)) {
    const setter = 'set' + key[0].toUpperCase() + key.slice(1)
    env[setter] = next => { effects.push(setter); state[key] = typeof next === 'function' ? next(state[key]) : next }
  }
  for (const name of ['refresh', 'reloadDetail', 'load', 'refreshSidebar', 'applyHealth', 'resetDisplayScriptsCache']) {
    env[name] = (...args) => { effects.push(name); if (name === 'applyHealth') state.health = args[0]; return Promise.resolve() }
  }
  return { env, state, confirmations, ipc, effects }
}
async function execute(spec, accepted, transport) {
  const main = extract(spec.file, spec.name)
  const helpers = (spec.helpers ?? []).map(helper => typeof helper === 'string' ? extract(spec.file, helper) : extract(helper.file, helper.name))
  const f = fixture(transport, accepted)
  const before = JSON.stringify(f.state)
  f.env.item = { pid: 424242, injected: true }
  const pendingTasks = []
  f.env.track = task => { pendingTasks.push(task); return task }
  const wrapper = helpers.map(fn => 'const ' + fn.name + ' = (' + fn.text + ');').join('\n') + (spec.setup ?? '') + '\n(' + main.text + ')'
  const compiled = ts.transpileModule(wrapper, {
    fileName: spec.file + '.probe.ts', reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
  })
  assert.equal((compiled.diagnostics ?? []).filter(d => d.category === ts.DiagnosticCategory.Error).length, 0)
  const context = vm.createContext(f.env, { codeGeneration: { strings: false, wasm: false } })
  const fn = new vm.Script(compiled.outputText, { filename: spec.file + ':' + main.startLine }).runInContext(context, { timeout: 1000 })
  await Promise.race([
    Promise.resolve(fn(...structuredClone(spec.args))),
    new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('handler timeout')), 2000); timer.unref() })
  ])
  await Promise.all(pendingTasks)
  const observed = { transport, confirmReturn: accepted, confirmCalls: f.confirmations.length, confirmationText: f.confirmations[0] ?? null, ipcCalls: f.ipc.length, targetCalls: f.ipc.filter(call => call.method === spec.target).length, stateUnchanged: JSON.stringify(f.state) === before, effects: f.effects, calls: f.ipc }
  try {
  assert.equal(f.confirmations.length, 1, spec.id + ': confirm exactly once, accepted=' + accepted)
  assert.ok(f.confirmations[0].trim(), 'non-empty confirmation message')
  if (accepted) {
    assert.equal(f.ipc.filter(call => call.method === spec.target).length, 1, 'positive control reaches target ' + spec.target)
  } else {
    assert.equal(f.ipc.length, 0, 'cancel must issue zero Nahida API / IPC-boundary calls')
    assert.equal(f.effects.length, 0, 'cancel must call no state setter or effect helper')
    assert.equal(JSON.stringify(f.state), before, 'all fixture state remains unchanged')
  }
  } catch (error) { error.observed = observed; throw error }
  return observed
}
function clearSearch() {
  const directory = path.join(root, 'src/renderer')
  const files = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) files.push(path.relative(root, full).replaceAll('\\', '/'))
    }
  }
  walk(directory)
  const references = [], directCalls = [], inventory = []
  for (const file of files) {
    const source = load(file)
    inventory.push({ path: file, sha256: source.hash })
    source.text.split(/\r?\n/).forEach((line, index) => {
      if (/memory\s*(?:\?\.)?\s*(?:\.\s*clear\b|\[\s*['"]clear['"]\s*\])|memoryClear\b|clear\s*:/.test(line)) references.push({ path: file, line: index + 1, text: line.trim() })
    })
    function visit(node) {
      if (ts.isCallExpression(node)) {
        const expression = node.expression.getText(source.ast).replace(/\s/g, '')
        if (/(?:^|\.)memory(?:\?\.)?\.clear$|(?:^|\.)memory\[['"]clear['"]\]$/.test(expression)) {
          directCalls.push({ path: file, line: source.ast.getLineAndCharacterOfPosition(node.getStart(source.ast)).line + 1, expression })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source.ast)
  }
  return { filesScanned: files.length, inventory, inventorySha256: hash(JSON.stringify(inventory)), references, directCalls,
    method: 'Recursive current renderer JS/TS/TSX source text search plus TypeScript AST call-expression search; adapter declaration retained separately.',
    limitation: 'Static search establishes no direct memory.clear renderer invocation in these sources; computed dynamic keys, runtime injection and arbitrary alias dataflow are not proven absent.' }
}
const rows = []
for (const spec of specs) {
  const row = { id: spec.id, status: 'FAIL', source: { path: spec.file, handler: spec.name }, hash: null,
    whatMock: { confirm: 'window.confirm returns false for cancellation; true only for positive control', nahida: 'every method is a local recursive spy, no Electron / HTTP / real IPC', closure: 'state and state setters, effect helpers; QQ run helper is extracted from current source, not mocked' },
    coverage: 'A-06 complete extracted handler execution with valid preconditions. A-05 real UI interaction is NOT exercised.', tests: [] }
  try {
    const fn = extract(spec.file, spec.name)
    row.source = { ...row.source, startLine: fn.startLine, endLine: fn.endLine, astKind: fn.astKind, completeFunction: fn.text,
      helpers: (spec.helpers ?? []).map(helper => typeof helper === 'string' ? extract(spec.file, helper) : extract(helper.file, helper.name)) }
    row.hash = { fileSha256: load(spec.file).hash, functionSha256: fn.sha256 }
    row.fixture = fixture('http', false).state
    const errors = []
    for (const transport of ['http', 'desktop']) {
      for (const accepted of [false, true]) {
        try { row.tests.push({ status: 'PASS', ...await execute(spec, accepted, transport) }) }
        catch (error) { errors.push(error.stack ?? String(error)); row.tests.push({ status: 'FAIL', transport, confirmReturn: accepted, ...(error.observed ?? {}), error: error.message }) }
      }
    }
    row.status = errors.length ? 'FAIL' : 'PASS'
    if (errors.length) row.error = errors.join('\n')
  } catch (error) { row.error = error.stack ?? String(error); if (error.observed) row.tests.push(error.observed) }
  rows.push(row)
  console.log(row.status + ' ' + row.id)
}
try {
  const search = clearSearch()
  rows.push({ id: 'memory.clear', status: search.directCalls.length === 0 ? 'N/A' : 'FAIL',
    source: { path: 'src/renderer', search }, hash: { rendererInventorySha256: search.inventorySha256 },
    whatMock: 'None. Current renderer source inventory and search only.',
    coverage: 'No extant direct renderer handler/button for memory.clear; no product button fabricated. API adapter declaration is not a caller. Dynamic cancellation not applicable.',
    ...(search.directCalls.length ? { error: 'Renderer call exists and needs handler coverage' } : {}) })
} catch (error) { rows.push({ id: 'memory.clear', status: 'FAIL', source: 'src/renderer', hash: null, whatMock: 'None', coverage: 'Source search failed', error: error.stack ?? String(error) }) }
// Detect concurrent edits during the run instead of silently claiming source binding.
const drift = [...loaded.entries()].filter(([file, source]) => hash(fs.readFileSync(path.join(root, file))) !== source.hash).map(([file]) => file)
const result = {
  status: rows.some(row => row.status === 'FAIL') || drift.length ? 'FAIL' : 'PASS',
  generatedAt: new Date().toISOString(), probe: path.relative(root, fileURLToPath(import.meta.url)).replaceAll('\\', '/'),
  criterion: 'A-06 dynamic function boundary (supplemental evidence)',
  coverage: { existingHandlers: 6, supplementaryQqButtonChain: 1, cancelExecutions: rows.flatMap(row => row.tests ?? []).filter(test => !test.confirmReturn).length,
    positiveControls: rows.flatMap(row => row.tests ?? []).filter(test => test.confirmReturn).length,
    uiA05: 'NOT RUN: requires real UI click → native confirm → cancel proof in a separate probe.',
    scope: 'Current source extracted with TypeScript AST, transpiled and executed in VM; legal selected/persona/meta/health/pending/process fixtures. No browser/Electron or external QQ/ST action.' },
  sourceDrift: drift, rows
}
fs.mkdirSync(path.dirname(output), { recursive: true })
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n')
console.log(JSON.stringify({ status: result.status, output, rows: rows.map(({ id, status }) => ({ id, status })), sourceDrift: drift }))
process.exitCode = result.status === 'PASS' ? 0 : 1
