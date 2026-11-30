import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import os from 'node:os'
import { bundleModule, installElectronStub, p } from './qq-test-util.mjs'

installElectronStub(os.tmpdir())
const require = createRequire(import.meta.url)
const electron = require('electron')
const deliveries = [[], []]
electron.BrowserWindow.getAllWindows = () => deliveries.map(events => ({
  isDestroyed: () => false,
  webContents: { isDestroyed: () => false, send: (channel, payload) => events.push({ channel, payload }) }
}))
const main = await bundleModule('phone-p46-main', [
  "export * from '" + p('src/main/features/phone/registry.ts') + "'",
  "export * from '" + p('src/main/features/phone/fanout.ts') + "'",
  "export { phoneSse } from '" + p('src/main/features/phone/sse.ts') + "'",
  "export { IPC } from '" + p('src/shared/ipc.ts') + "'"
].join('\n'))
const frames = []
main.phoneSse.open('test', { writeHead() {}, flushHeaders() {}, once() {}, write: frame => frames.push(frame), end() {} })
const handlers = new Map()
const target = { handle: (channel, listener) => handlers.set(channel, listener), removeHandler: channel => handlers.delete(channel) }
main.installPhoneRegistry(target)
let originalSends = 0
const originalEvent = { sender: { isDestroyed: () => false, send: () => originalSends++ }, identity: 'desktop' }
const payload = { sessionId: 'A', messageId: 'remote', delta: 'hi' }
for (const channel of [main.IPC.chatSend, main.IPC.chatRequestReply, main.IPC.chatRetry, main.IPC.chatResend]) {
  target.handle(channel, event => {
    assert.equal(event.identity, 'desktop')
    event.sender.send(main.IPC.chatDelta, payload)
    event.sender.send(main.IPC.chatDone, { ...payload, content: 'hi' })
    return 'ok'
  })
  assert.equal(await handlers.get(channel)(originalEvent), 'ok')
}
assert.equal(originalSends, 0, 'origin is not a second delivery path')
assert.deepEqual(deliveries.map(events => events.length), [8, 8])
assert.equal(frames.filter(frame => frame.includes('chat:delta')).length, 4)
assert.equal(frames.filter(frame => frame.includes('chat:done')).length, 4)
await main.dispatch(main.IPC.chatSend, [], { ...originalEvent, sender: main.createFanoutSender(() => true) })
assert.deepEqual(deliveries.map(events => events.length), [10, 10], 'HTTP dispatch fans out exactly once')
const size = deliveries[0].length
main.createFanoutSender(() => false).send(main.IPC.chatDelta, payload)
main.createFanoutSender(() => true).send('not:allowed', payload)
assert.equal(deliveries[0].length, size)
target.handle('native:test', event => assert.equal(event, originalEvent))
await handlers.get('native:test')(originalEvent)
main.phoneSse.disconnect()
console.log('PASS desktop/HTTP fanout, four stream producers, no duplicate delta, unchanged channel gate')

const events = {}
let reads = 0
let reader
const session = id => ({ id, title: id, mode: 'chat', messages: [{ id: id + '-local', content: '', role: 'assistant', status: 'streaming' }] })
let A = session('A'), B = session('B')
globalThis.window = { nahida: { chat: {
  listSessions: () => { reads++; return reader ? reader() : Promise.resolve([A, B]) },
  ...Object.fromEntries(['Delta', 'Reasoning', 'Tool', 'Approval', 'Done', 'Error'].map(name => ['on' + name, fn => { events[name] = fn; return () => {} }]))
} } }
const { useChatStore: store } = await bundleModule('phone-p46-renderer', "export { useChatStore } from '" + p('src/renderer/src/features/chat/store.ts') + "'")
await store.getState().init()
const tick = () => new Promise(resolve => setTimeout(resolve, 65))
const reset = () => { A = session('A'); B = session('B'); store.setState({ sessions: [A, B], activeId: 'A', streamingId: 'B', error: 'B-error', approval: { sessionId: 'B' } }); reads = 0; reader = undefined }
const done = id => ({ sessionId: 'A', messageId: id, content: 'complete', toolCalls: [] })
reset()
events.Delta(payload)
assert.equal(store.getState().streamingId, 'B', 'unknown delta does not steal stream')
assert.equal(reads, 0)
reader = async () => [{ ...A, messages: [...A.messages, { id: 'user', role: 'user', content: 'hi' }, { id: 'remote', role: 'assistant', content: 'complete' }] }, { ...B, title: 'not merged' }]
events.Done(done('remote')); events.Done(done('remote')); events.Error({ sessionId: 'A', messageId: 'remote', message: 'duplicate' })
await tick()
assert.equal(reads, 1)
assert.equal(store.getState().sessions[0].messages.length, 3)
assert.equal(store.getState().sessions[1], B)
assert.equal(store.getState().streamingId, 'B')
assert.equal(store.getState().error, 'B-error')
events.Done(done('remote')); await tick()
assert.equal(reads, 1, 'delayed duplicate is now known and does not refetch')
assert.equal(store.getState().streamingId, 'B', 'known A done preserves B generation')
reset()
store.setState({ activeId: 'B' })
events.Done(done('remote')); events.Error({ sessionId: 'A', messageId: 'remote', message: 'foreign' })
await tick()
assert.equal(reads, 0, 'foreign session never triggers refresh')
assert.equal(store.getState().sessions[1], B)
reset()
reader = async () => [{ ...A, messages: [...A.messages, { id: 'failed', role: 'assistant', status: 'error' }] }, B]
events.Error({ sessionId: 'A', messageId: 'failed', message: 'failure' })
await tick()
assert.equal(reads, 1)
assert.equal(store.getState().sessions[0].messages.at(-1).status, 'error')
reset()
let resolve
reader = () => new Promise(r => { resolve = r })
events.Done(done('remote'))
await tick()
store.getState().select('B'); store.getState().select('A')
resolve([{ ...A, title: 'stale' }, B]); await tick()
assert.equal(store.getState().sessions[0], A, 'switch away and back invalidates in-flight snapshot')
reset()
reader = () => new Promise(r => { resolve = r })
events.Done(done('remote')); await tick()
events.Delta({ sessionId: 'A', messageId: 'A-local', delta: 'newer' })
resolve([{ ...A, title: 'stale' }, B]); await tick()
assert.equal(store.getState().sessions[0].messages[0].content, 'newer', 'local delta beats stale refetch')
reset()
reader = () => new Promise(r => { resolve = r })
events.Done(done('remote')); await tick()
store.setState({ sessions: [B] })
resolve([A, B]); await tick()
assert.deepEqual(store.getState().sessions, [B], 'deleted session is never resurrected')
reset()
const pending = []
reader = () => new Promise(r => pending.push(r))
events.Done(done('first')); await tick()
events.Done(done('second')); events.Done(done('second'))
assert.equal(reads, 1, 'single flight')
pending.shift()([{ ...A, title: 'old' }, B]); await tick()
assert.equal(reads, 2, 'new terminal during fetch causes one trailing refresh')
assert.equal(store.getState().sessions[0], A, 'superseded snapshot is discarded')
pending.shift()([{ ...A, title: 'latest' }, B]); await tick()
assert.equal(store.getState().sessions[0].title, 'latest')
reset()
reader = async () => { throw Error('offline') }
events.Done(done('remote')); await tick()
assert.equal(store.getState().error, 'B-error')
assert.equal(store.getState().sessions[0], A)
reset()
window.nahida.chat.send = async () => {
  events.Delta({ sessionId: 'A', messageId: 'fast', delta: 'instant' })
  events.Done(done('fast'))
  return { userMessage: { id: 'fast-user', role: 'user', content: 'fast' }, assistantMessage: { id: 'fast', role: 'assistant', content: '', status: 'streaming' } }
}
await store.getState().send('fast')
await tick()
assert.equal(reads, 0, 'pre-response events replay after send installs placeholders, without refetch')
assert.equal(store.getState().sessions[0].messages.at(-1).content, 'complete')
assert.equal(store.getState().sessions[0].messages.at(-1).status, 'done')
assert.equal(store.getState().streamingId, null)
reset()
reader = () => new Promise(r => { resolve = r })
events.Done(done('remote')); await tick()
await store.getState().send('fast')
resolve([{ ...A, title: 'old-before-send' }, B]); await tick()
assert.equal(store.getState().sessions[0].messages.at(-1).id, 'fast')
assert.equal(store.getState().sessions[0].messages.at(-1).content, 'complete', 'in-flight remote refresh never overwrites immediate local send')
console.log('PASS unknown delta/done/error, debounce, foreign isolation, failure, switch race, local mutation race, single-flight trailing refresh')
