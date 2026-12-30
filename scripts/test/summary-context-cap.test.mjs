/**
 * P4.7 施工判据：摘要失败时上下文仍然封顶（A-01 ~ A-08）。
 *
 * 用户要求：**摘要没压成功时，也永远只给模型最近 W 条**。
 * 本夹具只测「窗口边界」，不测模型质量——LLM 全是桩：
 * - 失败桩：每次调用直接抛错（模拟 provider 挂掉）
 * - 成功桩：返回固定四段文本（模拟正常压缩）
 *
 * 三条分支的期望（蓝图 §二，单位是「条」不是「轮」）：
 * ① 摘要关闭 → 全量（用户自己的选择，不动）
 * ② 开了摘要但从未成功 → 封顶 W（旧实现返回全量）
 * ③ 有摘要、压缩失败 → 封顶 W 且不越过 covered（旧实现从旧 covered 一路数到末尾，无界）
 *
 * 跑法：node scripts/test/summary-context-cap.test.mjs
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { bundleModule, createChecker, installElectronStub, p } from './qq-test-util.mjs'

const { check, done } = createChecker()
const deadline = setTimeout(() => { console.error('summary cap suite deadline exceeded'); process.exit(1) }, 90000)
deadline.unref()

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-summary-cap-'))
installElectronStub(userData)

const EXPORTS = [
  "export * from '" + p('src/main/features/summary/service.ts') + "'",
  "export { settingsStore } from '" + p('src/main/features/settings/settingsStore.ts') + "'"
].join('\n')
const mod = await bundleModule('summary-cap', EXPORTS)

// ── 配置读者：与 production 的「每次现读」同姿势，改完立刻生效 ────────────────
const BASE = {
  provider: 'mock',
  baseUrl: '',
  apiKey: '',
  model: 'demo',
  temperature: 0.7,
  summary: {
    enabled: true,
    triggerCount: 40,
    windowCount: 80,
    shortTermMaxChars: 400,
    longTermMaxChars: 1200,
    userInfoMaxChars: 600,
    promisesMaxChars: 400
  }
}
let current = { ...BASE, summary: { ...BASE.summary } }
const readSettings = () => ({ ...current, summary: { ...current.summary } })
function setSummary(patch) {
  current = { ...BASE, summary: { ...BASE.summary, ...patch } }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const msg = (id, index) => ({
  id,
  role: index % 2 === 0 ? 'user' : 'assistant',
  content: '第 ' + index + ' 段',
  createdAt: Date.now(),
  status: 'done'
})
/** 从 index=from 起造 count 条；角色按**绝对下标**交替，拼接时不会打乱首条是 user */
const fill = (prefix, from, count) =>
  Array.from({ length: count }, (_, i) => msg(prefix + (from + i), from + i))

function makeService(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-summary-cap-' + name + '-'))
  const store = new mod.SummaryStore(() => dir)
  return { dir, store, service: new mod.SummaryService(store, readSettings) }
}

function failingProvider(reason) {
  let calls = 0
  return {
    provider: { id: 'fake', label: 'fake', async *stream() { calls += 1; throw new Error(reason) } },
    calls: () => calls
  }
}

function workingProvider() {
  let calls = 0
  return {
    provider: {
      id: 'fake',
      label: 'fake',
      async *stream(req) {
        calls += 1
        const system = (req.messages.find((m) => m.role === 'system') || {}).content || ''
        yield { type: 'text', text: system.includes('用户画像') ? '用户叫阿离。' : '他们在聊搬家。' }
        yield { type: 'finish', reason: 'stop' }
      }
    },
    calls: () => calls
  }
}

/** 只按轮次等待（不读 Date.now：下面会把时钟往前拨） */
async function waitCovered(service, sessionId, expected, attempts = 500) {
  for (let i = 0; i < attempts; i += 1) {
    if ((service.stateOf(sessionId)?.coveredCount ?? -1) === expected) return true
    await sleep(10)
  }
  return false
}

/** 一次采样：窗口、覆盖边界、窗口首条在会话里的下标 */
function windowOf(service, session, windowCount) {
  const history = service.historyOf(session)
  const covered = service.stateOf(session.id)?.coveredCount ?? 0
  const firstIndex = history.length > 0
    ? session.messages.findIndex((m) => m.id === history[0].id)
    : -1
  // 兜底分支会回到最近一条 user：先算出它的下标，断言才好对着比
  let lastUser = session.messages.length - 1
  while (lastUser >= 0 && session.messages[lastUser].role !== 'user') lastUser -= 1
  const fallbackStart = lastUser >= 0 ? lastUser : session.messages.length - 1
  return { history, covered, firstIndex, length: history.length, windowCount, total: session.messages.length, fallbackStart }
}

/**
 * F-01 / A-04 的统一断言。
 *
 * A-04 的唯一豁免：**刚压缩完就来取历史**（covered === 总条数）时窗口会空，
 * 实现会兜底回退到最近一条 user（否则 buildPayload 只剩 system 段或 assistant 开头，
 * Anthropic/Gemini 直接 400）。该例外必须是「首条下标 = 最近一条 user 的下标」。
 */
function assertWindow(label, sample) {
  check(label + '：条数 ≤ W', sample.length <= sample.windowCount, sample.length)
  const exempt = sample.covered === sample.total
  check(
    label + '：首条下标 ≥ covered' + (exempt ? '（刚压缩完，回退到最近一条 user）' : ''),
    exempt
      ? sample.length > 0 && sample.firstIndex === sample.fallbackStart
      : sample.firstIndex >= sample.covered,
    sample.firstIndex + ' / covered ' + sample.covered
  )
}

// ── 场景 1：压缩一直失败（A-01 / A-04 / A-08 / F-05）────────────────────────
const W = 80
setSummary({ windowCount: W, triggerCount: 40 })
const failing = makeService('fail')
const sessionFail = { id: 'cap-fail', messages: fill('f', 0, 300) }
const down = failingProvider('CAP_PROVIDER_DOWN')

const debugLines = []
const originalDebug = console.debug
console.debug = (...args) => { debugLines.push(args.join(' ')) }

let failState
const roundSamples = []
let maxLength = 0
try {
  failing.service.schedule(sessionFail, down.provider, current)
  for (let i = 0; i < 500 && down.calls() < 4; i += 1) await sleep(10)
  await sleep(150) // 等 compress 的 catch 落库（lastError 写入）
  failState = failing.service.stateOf('cap-fail')

  // 300 轮：每轮先取一次历史，再追加 user+assistant 两条（两条成对，角色对齐不漂）
  for (let round = 1; round <= 300; round += 1) {
    const sample = windowOf(failing.service, sessionFail, W)
    if (sample.length > maxLength) maxLength = sample.length
    if (round % 100 === 0) roundSamples.push(sample)
    // 每 20 轮再触发一次：冷却期内会直接返回，证明不会偷偷压缩、也不会把边界推走
    if (round % 20 === 0) failing.service.schedule(sessionFail, down.provider, current)
    sessionFail.messages.push(...fill('f', 300 + (round - 1) * 2, 2))
  }
} finally {
  console.debug = originalDebug
}

check('A-01 前置：压缩确实失败且边界不移动',
  Boolean(failState) && failState.coveredCount === 0 && /CAP_PROVIDER_DOWN/.test(failState.lastError ?? ''),
  failState && (failState.coveredCount + '/' + failState.lastError))
check('A-01 失败场景跑满 300 轮窗口始终 ≤ W', maxLength <= W, maxLength)
check('A-08 第 100 / 200 / 300 轮长度相等',
  roundSamples.length === 3 && roundSamples.every((s) => s.length === roundSamples[0].length),
  roundSamples.map((s) => s.length).join(' / '))
check('A-08 三条都 ≤ W', roundSamples.every((s) => s.length <= W))
check('A-08 失败场景会话已长到 900 条（确实在增长）', sessionFail.messages.length === 900, sessionFail.messages.length)
roundSamples.forEach((sample, index) => assertWindow('A-04 失败场景第 ' + ((index + 1) * 100) + ' 轮', sample))
check('F-05 截断留下 debug 日志（含会话 id 与丢弃条数）',
  debugLines.some((line) => line.includes('上下文封顶') && line.includes('cap-fail') && /\d+ 条/.test(line)),
  debugLines.length)

// ── 场景 2：从未成功过（A-02 / A-04）──────────────────────────────────────────
setSummary({ windowCount: W, triggerCount: 40 })
const fresh = makeService('fresh')
const sessionFresh = { id: 'cap-fresh', messages: fill('n', 0, 300) }
const freshSample = windowOf(fresh.service, sessionFresh, W)
check('A-02 前置：没有任何摘要记录', fresh.service.stateOf('cap-fresh') === null)
check('P4.8 A-08 没试过返回全量 300 条', freshSample.length === 300, freshSample.length)
check('P4.8 A-08 全量从首条开始', freshSample.firstIndex === 0, freshSample.firstIndex)
check('P4.8 A-08 新会话 30 条保持原数组', fresh.service.historyOf({ id: 'fresh30', messages: sessionFresh.messages.slice(0, 30) }).length === 30)
const freshDown = failingProvider('FIRST_ATTEMPT_FAILED')
fresh.service.schedule(sessionFresh, freshDown.provider, current)
for (let i = 0; i < 500 && !fresh.service.stateOf('cap-fresh')?.lastError; i++) await sleep(10)
check('P4.8 A-09 首次失败已落盘', /FIRST_ATTEMPT_FAILED/.test(new mod.SummaryStore(() => fresh.dir).load().get('cap-fresh\u0000default')?.lastError ?? ''))
assertWindow('P4.8 A-09 首次失败后', windowOf(fresh.service, sessionFresh, W))

// ── 场景 3：正常压缩（A-03 / A-04）───────────────────────────────────────────
// 压缩成功也会留下 lastAttemptAt，下一次 schedule 在 60s 失败冷却内直接返回。
// 生产里两次压缩之间至少隔着 triggerCount 条消息，这里把时钟往前拨来跨过冷却——
// 走的是**真实**的冷却闸，而不是把闸门拆掉。
setSummary({ windowCount: 8, triggerCount: 4 })
const normal = makeService('normal')
const up = workingProvider()
const sessionNormal = { id: 'cap-normal', messages: fill('p', 0, 6) }
const realNow = Date.now
let skew = 0
Date.now = () => realNow() + skew
const normalSamples = []
try {
  skew += 61_000
  normal.service.schedule(sessionNormal, up.provider, current)
  check('A-03 前置：正常压缩把游标推到末尾',
    await waitCovered(normal.service, 'cap-normal', 6), normal.service.stateOf('cap-normal')?.coveredCount)

  for (let step = 1; step <= 3; step += 1) {
    const base = sessionNormal.messages.length
    sessionNormal.messages.push(...fill('p', base, 4)) // 一次攒满 triggerCount
    normalSamples.push({ label: '第 ' + step + ' 次压缩前', ...windowOf(normal.service, sessionNormal, 8) })
    skew += 61_000
    normal.service.schedule(sessionNormal, up.provider, current)
    const advanced = await waitCovered(normal.service, 'cap-normal', sessionNormal.messages.length)
    check('A-03 第 ' + step + ' 次压缩把游标推到末尾', advanced, normal.service.stateOf('cap-normal')?.coveredCount)
    normalSamples.push({ label: '第 ' + step + ' 次压缩后', ...windowOf(normal.service, sessionNormal, 8) })
  }
} finally {
  Date.now = realNow
}
check('A-03 正常路径每次取样都 ≤ W', normalSamples.every((s) => s.length <= 8), normalSamples.map((s) => s.length).join(' / '))
normalSamples.forEach((sample) => assertWindow('A-04 正常路径' + sample.label, sample))
check('A-04 正常路径只在「刚压缩完」这一处回退到最近一条 user，其余都不越过 covered',
  normalSamples.every((s) => s.covered === s.total
    ? s.firstIndex === s.fallbackStart
    : s.firstIndex >= s.covered),
  normalSamples.map((s) => s.firstIndex + '/' + s.covered + '/' + s.total).join(' / '))

// ── 场景 4：W = 0 的保底（A-05）─────────────────────────────────────────────
setSummary({ windowCount: 0, triggerCount: 4 })
const zero = makeService('zero')
const sessionZero = { id: 'cap-zero', messages: fill('z', 0, 20) }
zero.store.save(new Map([[
  'cap-zero\u0000default',
  {
    sessionId: 'cap-zero',
    personaId: 'default',
    coveredCount: 10,
    anchorMessageId: 'z9',
    sections: { short_term: '近期', long_term: '长期', user_info: '画像', promises: '约定' },
    updatedAt: 1,
    lastError: null,
    lastAttemptAt: 0
  }
]]))
const zeroSample = windowOf(zero.service, sessionZero, 0)
check('A-05 W=0 回落到 covered 之后而不是清空', zeroSample.length === 10, zeroSample.length)
check('A-05 W=0 首条下标 = covered', zeroSample.firstIndex === 10, zeroSample.firstIndex)

// W=0 且从未成功：没有覆盖边界可回落 → 全量，且非空
const zeroFresh = makeService('zero-fresh')
const sessionZeroFresh = { id: 'cap-zero-fresh', messages: fill('y', 0, 12) }
check('A-05 W=0 无摘要时回落到全量（非空）',
  zeroFresh.service.historyOf(sessionZeroFresh).length === 12,
  zeroFresh.service.historyOf(sessionZeroFresh).length)

// ── 场景 5：摘要关闭（A-06）─────────────────────────────────────────────────
setSummary({ enabled: false })
const off = makeService('off')
const sessionOff = { id: 'cap-off', messages: fill('o', 0, 300) }
const offHistory = off.service.historyOf(sessionOff)
check('A-06 关闭摘要仍是全量（且是同一个数组，零拷贝）',
  offHistory === sessionOff.messages && offHistory.length === 300, offHistory.length)

const dirOff = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-summary-cap-off2-'))
const storeOff = new mod.SummaryStore(() => dirOff)
storeOff.save(new Map([[
  'cap-off2\u0000default',
  {
    sessionId: 'cap-off2',
    personaId: 'default',
    coveredCount: 120,
    anchorMessageId: 'r119',
    sections: { short_term: '近期', long_term: '长期', user_info: '画像', promises: '约定' },
    updatedAt: 1,
    lastError: null,
    lastAttemptAt: 0
  }
]]))
const off2 = new mod.SummaryService(storeOff, readSettings)
const sessionOff2 = { id: 'cap-off2', messages: fill('r', 0, 300) }
check('A-06 关闭摘要时即使有摘要记录也不封顶',
  off2.historyOf(sessionOff2).length === 300, off2.historyOf(sessionOff2).length)

clearTimeout(deadline)
done()
