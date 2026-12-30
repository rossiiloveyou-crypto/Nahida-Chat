/** P4.8: real SummaryService + temporary persisted store, deterministic providers. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bundleModule, createChecker, installElectronStub, p } from './qq-test-util.mjs'
const { check, done } = createChecker()
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-summary-robust-'))
installElectronStub(root)
const mod = await bundleModule('summary-robust', "export * from '" + p('src/main/features/summary/service.ts') + "'")
const keys = ['short_term', 'long_term', 'user_info', 'promises']
let settings = { provider: 'fake', model: 'one', baseUrl: 'https://fixture.invalid', modelProfiles: [], summary: { enabled: true, triggerCount: 2, windowCount: 4 } }
const sleep = () => new Promise(resolve => setTimeout(resolve, 5))
const fill = (from, count) => Array.from({ length: count }, (_, i) => ({ id: 'm' + (from + i), role: (from + i) % 2 ? 'assistant' : 'user', content: 'fixture ' + (from + i), status: 'done', createdAt: 1 }))
function fixture(name, outcomes, seeded = true) {
  const dir = path.join(root, name); fs.mkdirSync(dir)
  const store = new mod.SummaryStore(() => dir)
  const session = { id: name, messages: fill(0, 8) }
  const sections = Object.fromEntries(keys.map(key => [key, 'OLD-' + key]))
  if (seeded) store.save(new Map([[name, { sessionId: name, personaId: 'default', coveredCount: 2, anchorMessageId: 'm1', sections, updatedAt: 1, lastAttemptAt: 0, lastError: null }]]))
  const service = new mod.SummaryService(store, () => settings)
  let calls = 0
  const provider = { id: 'fake', async *stream() {
    const index = calls++ % 4; const out = outcomes[index]
    if (out instanceof Error) throw out
    if (typeof out === 'function') { yield* out(); return }
    yield { type: 'text', text: out }; yield { type: 'finish', reason: 'stop' }
  } }
  const run = async (manual = false) => {
    service.schedule(session, 'default', provider, settings, manual)
    for (let i = 0; i < 400 && service.jobs.size; i++) await sleep()
    if (service.jobs.size) throw new Error('job did not settle')
    return service.stateOf(name)
  }
  return { dir, store, session, sections, service, provider, run, calls: () => calls }
}
const ok = keys.map(key => 'NEW-' + key)
const all = fixture('all-refused', ['cannot assist', "I'm sorry", "I can't help", '无法协助'])
let state = await all.run()
check('A-01 all refused advances target', state.coveredCount === 8 && state.anchorMessageId === 'm7')
check('A-01 all sections preserve old plus exact readable count marker', keys.every(key => state.sections[key].startsWith('OLD-' + key) && state.sections[key].includes('此处 6 条对话因模型安全策略未能摘要')))
await all.run(); check('A-01 unchanged next round does not retry', all.calls() === 4)
check('F-06 refusal is readable', /被模型拒绝/.test(state.lastError))
const partial = fixture('partial', [ok[0], '不能提供', ok[2], ok[3]])
state = await partial.run()
check('A-02 partial success advances target', state.coveredCount === 8)
check('A-02 three success sections updated', ['short_term','user_info','promises'].every(key => state.sections[key] === 'NEW-' + key))
check('A-02 refused section preserves old plus marker', state.sections.long_term.startsWith('OLD-long_term') && state.sections.long_term.includes('未能摘要'))
for (const reason of ['ECONNRESET', 'timeout', 'HTTP 401', 'HTTP 403', 'HTTP 429', "I'm sorry HTTP error"]) {
  const f = fixture('network-' + reason.replaceAll(' ', '-').replaceAll("'", ''), [ok[0], new Error(reason), ok[2], ok[3]])
  const s = await f.run()
  check('A-03 transient never advances: ' + reason, s.coveredCount === 2 && s.anchorMessageId === 'm1')
  check('A-03 transient without refusal preserves every section: ' + reason, JSON.stringify(s.sections) === JSON.stringify(f.sections))
  check('F-06 transient readable: ' + reason, s.lastError.includes('调用失败') && !s.lastError.includes('被模型拒绝'))
}
const mixed = fixture('mixed', [ok[0], 'cannot assist', new Error('ECONNRESET'), ok[3]])
state = await mixed.run()
check('matrix mixed does not advance', state.coveredCount === 2 && state.anchorMessageId === 'm1')
check('matrix mixed commits only ok', state.sections.short_term === ok[0] && state.sections.promises === ok[3] && state.sections.long_term === mixed.sections.long_term && state.sections.user_info === mixed.sections.user_info)
check('matrix mixed writes no skip marker', Object.values(state.sections).every(value => !value.includes('未能摘要')))
const errorJson = fixture('error-json', Array(4).fill('  {"error": {"message": "provider failed"}}'))
state = await errorJson.run()
check('A-04 error JSON classified refused', state.coveredCount === 8 && /被模型拒绝/.test(state.lastError))
check('A-04 disk never contains error JSON', !fs.readFileSync(path.join(errorJson.dir, 'summaries.json'), 'utf8').includes('{"error"'))
check('A-04 reload has markers only', Object.values(new mod.SummaryService(errorJson.store, () => settings).stateOf('error-json').sections).every(value => value.includes('未能摘要') && !value.includes('provider failed')))
for (const text of ["I'm sorry", 'I’m sorry', "I can't help", 'I cannot help', 'cannot assist', '无法协助', '不能提供', '{"error" :null}']) check('classification refusal: ' + text, mod.classifySummaryContent(text).kind === 'refused')
for (const text of ['ordinary summary', '{"fact":1}', 'there was an error in the story']) check('classification ok: ' + text, mod.classifySummaryContent(text).kind === 'ok')
const normal = fixture('normal', ok)
state = await normal.run()
check('A-06 normal four section commit', keys.every(key => state.sections[key] === 'NEW-' + key) && state.coveredCount === 8 && state.lastError === null)
check('A-06 persisted and reload equivalent', JSON.stringify(new mod.SummaryService(normal.store, () => settings).stateOf('normal')) === JSON.stringify(state))
const back = fixture('backoff', Array(4).fill('cannot assist'))
await back.run()
const attempts = [0]
for (let round = 1; round <= 30; round++) {
  back.session.messages.push(...fill(back.session.messages.length, 2))
  const before = back.calls(); await back.run()
  if (back.calls() > before) attempts.push(round)
}
check('A-05 exact 1/4/16 skipped rounds then stop', JSON.stringify(attempts) === JSON.stringify([0,2,7,24]), attempts.join(','))
check('A-05 twenty rounds significantly fewer requests', attempts.filter(n => n <= 20).length === 3)
check('A-05 paused status explains recovery', /已暂停/.test(back.service.stateOf('backoff').lastError))
let before = back.calls(); await back.run(true)
check('manual retry resets pause and immediately runs pending below threshold too', back.calls() === before + 4)
settings = { ...settings, model: 'two' }; back.session.messages.push(...fill(back.session.messages.length, 2)); before = back.calls(); await back.run()
check('model change resets refusal backoff', back.calls() === before + 4)
back.service.forget('backoff'); check('forget clears backoff', !back.service.refusals.size)
const untried = fixture('untried', Array(4).fill(new Error('DOWN')), false)
check('A-08 no record returns full original array', untried.service.historyOf(untried.session) === untried.session.messages)
await untried.run()
check('A-09 failure persisted before bounded history', untried.store.load().get('untried' + String.fromCharCode(0) + 'default').lastAttemptAt > 0 && untried.service.historyOf(untried.session).length <= 4)
const pending = []; const late = fixture('late', Array(4).fill(async function* () { await new Promise(resolve => pending.push(resolve)); yield { type: 'text', text: 'late' } }))
late.service.schedule(late.session, late.provider, settings)
late.service.forget('late'); pending.forEach(resolve => resolve()); await sleep()
check('cancellation prevents old job resurrecting deleted summary', late.service.stateOf('late') === null)
// §12: add first, reproduce failures against the pre-ruling implementation.
for (const raw of ['', '   ']) check('A-10 classifier empty is distinct', mod.classifySummaryContent(raw).kind === 'empty')
const emptyPromises = fixture('empty-promises', [ok[0], ok[1], ok[2], ''])
state = await emptyPromises.run()
check('A-10 empty promises clears old list and advances', state.sections.promises === '' && state.coveredCount === 8 && state.lastError === null)
const realNow = Date.now; let clock = realNow()
Date.now = () => clock
try {
  for (let round = 0; round < 24; round++) {
    clock += 61000; emptyPromises.session.messages.push(...fill(emptyPromises.session.messages.length, 2)); await emptyPromises.run()
  }
} finally { Date.now = realNow }
check('A-11 all 25 empty-promises compressions commit without pause', emptyPromises.calls() === 100 && emptyPromises.service.stateOf('empty-promises').coveredCount === emptyPromises.session.messages.length && emptyPromises.service.refusals.size === 0)
const emptyShort = fixture('empty-short', ['', ok[1], ok[2], ok[3]])
state = await emptyShort.run()
check('A-12 empty short is transient and preserves entire batch', state.coveredCount === 2 && JSON.stringify(state.sections) === JSON.stringify(emptyShort.sections) && state.lastError.startsWith('调用失败：摘要返回空内容') && emptyShort.service.refusals.size === 0)
for (const index of [1, 2]) {
  const outcomes = [...ok]; outcomes[index] = ''
  const f = fixture('empty-old-' + index, outcomes); const s = await f.run()
  check('A-13 empty response preserves nonempty old ' + keys[index], s.coveredCount === 2 && s.sections[keys[index]] === f.sections[keys[index]] && !s.lastError.includes('被模型拒绝') && f.service.refusals.size === 0)
}
const emptyFirst = fixture('empty-first', [ok[0], '', ' ', ''], false)
state = await emptyFirst.run()
check('A-14 first empty long/user/promises accepted', state.coveredCount === 8 && state.sections.long_term === '' && state.sections.user_info === '' && state.sections.promises === '' && state.lastError === null)
const emptyMixed = fixture('empty-mixed', ['', 'cannot assist', ok[2], ok[3]])
state = await emptyMixed.run()
check('A-15 empty short plus refusal follows mixed matrix', state.coveredCount === 2 && state.sections.short_term === emptyMixed.sections.short_term && state.sections.long_term === emptyMixed.sections.long_term && state.sections.user_info === ok[2] && state.sections.promises === ok[3] && state.lastError.includes('调用失败：摘要返回空内容') && state.lastError.includes('被模型拒绝'))
// A-16..18: real ChatService retry entry -> real SummaryService and persisted records.
const retryMod = await bundleModule('summary-retry-entry', [
  'export { chatService } from ' + JSON.stringify(p('src/main/features/chat/chatService.ts')),
  'export { settingsStore } from ' + JSON.stringify(p('src/main/features/settings/settingsStore.ts')),
  'export * from ' + JSON.stringify(p('src/main/features/summary/service.ts'))
].join('\n'))
retryMod.settingsStore.save({ summary: { ...retryMod.settingsStore.get().summary, enabled: true, triggerCount: 2 } })
const privateId = 'qq:10001:private:20002', groupId = 'qq:10001:group:30003', noGroup = 'qq:10001:group:40004'
fs.writeFileSync(path.join(root, 'sessions.json'), JSON.stringify([privateId, groupId, noGroup].map(id => ({ id, title: id, messages: fill(0, 8), mode: 'chat', createdAt: 1, updatedAt: 1 }))))
const retryStore = new retryMod.SummaryStore(() => root)
const keyOf = (id, persona) => id + String.fromCharCode(0) + persona
const row = (id, persona) => ({ sessionId: id, personaId: persona, coveredCount: 2, anchorMessageId: 'm1', sections: { ...normal.sections }, updatedAt: 1, lastAttemptAt: 0, lastError: null })
const retryRows = [[privateId,'private-persona'],[groupId,'group-A'],[groupId,'group-B'],['desktop-root','root-persona']].map(([id,persona]) => [keyOf(id,persona),row(id,persona)])
retryStore.save(new Map(retryRows))
const singleton = retryMod.summaryService, chat = retryMod.chatService, askedUsers = [], retryLogs = []
const originalPersona = chat.activePersonaOf, originalProvider = chat.summaryProvider, originalConsole = console.warn
chat.activePersonaOf = user => { askedUsers.push(user); return user === '20002' ? 'private-persona' : 'root-persona' }
chat.summaryProvider = () => ({ id: 'fake', async *stream() { yield { type: 'text', text: 'RETRY-COMMITTED' }; yield { type: 'finish', reason: 'stop' } } })
const settleRetries = async () => { for (let i=0; i<400 && singleton.jobs.size; i++) await sleep(); if (singleton.jobs.size) throw new Error('retry did not settle') }
try {
  const rootBefore = JSON.stringify(singleton.stateOf('desktop-root','root-persona'))
  singleton.refusals.set(keyOf('desktop-root','root-persona'), { identity: 'root', failures: 4, remaining: Infinity, lastTail: 'm7' })
  for (const [id,persona] of [[privateId,'private-persona'],[groupId,'group-A'],[groupId,'group-B']]) singleton.refusals.set(keyOf(id,persona), { identity: 'paused', failures: 4, remaining: Infinity, lastTail: 'm7' })
  console.warn = (...args) => retryLogs.push(args.join(' '))
  const replyPrivate = chat.retrySummary(privateId); await settleRetries()
  check('A-16 private retry resolves chatId not root', askedUsers.join(',') === '20002' && singleton.stateOf(privateId,'private-persona').coveredCount === 8 && singleton.stateOf(privateId,'root-persona') === null)
  const replyGroup = chat.retrySummary(groupId); await settleRetries()
  check('A-17 group retries every existing persona without root lookup', askedUsers.join(',') === '20002' && ['group-A','group-B'].every(persona => singleton.stateOf(groupId,persona).coveredCount === 8 && !singleton.refusals.has(keyOf(groupId,persona))))
  check('A-17 root summary and pause unchanged', JSON.stringify(singleton.stateOf('desktop-root','root-persona')) === rootBefore && singleton.refusals.get(keyOf('desktop-root','root-persona')).failures === 4)
  const diskBefore = fs.readFileSync(retryStore.file(),'utf8'); let noRecordError = ''
  try { chat.retrySummary(noGroup) } catch (error) { noRecordError = error.message }
  check('A-17 empty group errors without writing any summary', noRecordError.includes('还没有摘要记录') && fs.readFileSync(retryStore.file(),'utf8') === diskBefore)
  check('A-18 channel retry logs and returned payload carry no root key', !JSON.stringify([replyPrivate,replyGroup,retryLogs]).includes('root-persona') && ![...retryStore.load().keys()].some(key => (key.startsWith(privateId) || key.startsWith(groupId) || key.startsWith(noGroup)) && key.endsWith('root-persona')))
} finally { chat.activePersonaOf = originalPersona; chat.summaryProvider = originalProvider; console.warn = originalConsole }
// F-05-1: ineligible rounds must not consume refusal backoff.
const settingsBeforeDefault = settings
settings = { ...settings, summary: { ...settings.summary, triggerCount: 40 } }
const defaultBack = fixture('default-backoff', Array(4).fill('cannot assist'), false)
defaultBack.session.messages = fill(0, 80)
const defaultAttempts = [0]; await defaultBack.run()
const defaultNow = Date.now; let defaultClock = defaultNow(); Date.now = () => defaultClock
let ineligiblePreserved = true, duplicatePreserved = true
try {
 for(let round=1;round<=110;round++){
  defaultClock += 61000; defaultBack.session.messages.push(...fill(defaultBack.session.messages.length,2))
  const currentState = defaultBack.service.stateOf('default-backoff')
  const pendingCount = defaultBack.session.messages.length - currentState.coveredCount
  const b = [...defaultBack.service.refusals.values()][0]; const remainingBefore = b?.remaining
  const callsBefore = defaultBack.calls(); await defaultBack.run()
  if(pendingCount < 40 && b?.failures < 4 && b?.remaining !== remainingBefore) ineligiblePreserved = false
  if(defaultBack.calls()>callsBefore)defaultAttempts.push(round)
  const after = [...defaultBack.service.refusals.values()][0]; const afterRemaining = after?.remaining; const afterCalls = defaultBack.calls()
  await defaultBack.run()
  if(after?.remaining !== afterRemaining || defaultBack.calls() !== afterCalls) duplicatePreserved=false
 }
} finally { Date.now=defaultNow; settings=settingsBeforeDefault }
check('F-05-1 default threshold postpones requests by 1/4/16 eligible rounds', JSON.stringify(defaultAttempts)===JSON.stringify([0,21,45,81]),defaultAttempts.join(','))
check('F-05-1 below-threshold rounds preserve countdown',ineligiblePreserved)
check('F-05-1 duplicate tail never consumes another eligible round',duplicatePreserved)
check('F-05-1 fourth refusal still pauses subsequent eligible rounds',defaultBack.calls()===16 && /已暂停/.test(defaultBack.service.stateOf('default-backoff').lastError))
done()
