import { create } from 'zustand'
import type {
  ChatDelta,
  ChatDone,
  ChatFailure,
  ChatReasoning,
  ConversationMode,
  CreateSessionInput,
  Message,
  Session,
  UpdateSessionInput
} from '@shared/types'
import type { ToolApprovalTicket, ToolCallRecord } from '@shared/tools'

interface ChatStore {
  sessions: Session[]
  activeId: string | null
  ready: boolean
  streamingId: string | null
  approval: ToolApprovalTicket | null
  error: string | null
  /**
   * 还没有会话时，首页滑块选中的模式（P6 §4.6）。
   *
   * 存在这里而不是 ChatPage 的 useState：侧栏要据此决定「显示不显示工作区段」，
   * 所以这个值必须是**跨组件可见**的真源。有活动会话时以会话自己的 mode 为准，
   * 这个字段只负责「草稿态」。
   */
  draftMode: ConversationMode
  setDraftMode: (mode: ConversationMode) => void
  init: () => Promise<void>
  createSession: (input?: CreateSessionInput) => Promise<void>
  updateSession: (patch: UpdateSessionInput) => Promise<void>
  removeSession: (id: string) => Promise<void>
  /**
   * 从主进程重新拉一遍会话列表。
   *
   * 用在"主进程单方面改过会话"之后 —— 典型场景：删掉一个工作区，
   * 主进程把绑在上面的会话改绑并落盘了，渲染层手里的副本还带着失效 id。
   * 这时不要在渲染层自己推算改绑目标（那等于把顺位规则实现两遍，
   * 而且渲染层的 catalog 可能已经过期，算出来就是错的），直接问主进程要结果。
   */
  resync: () => Promise<void>
  select: (id: string) => void
  /**
   * P7：把一条故事会话并入 sessions（同 id 替换，否则前插）并设为活动。
   *
   * 🔴 必须并入而不是另存：流式 reducer 靠 ownedByWindow(state.sessions, sessionId) 判归属，
   *    故事会话不在 sessions 里，打字机增量与完成事件都会被丢掉（E9）。
   * 🔴 init() / resync() 仍只拉 listDesktopSessions() —— 切工作区后故事会话会从 sessions 消失，
   *    这是有意的（不长期占内存），openStory 可重新拽回。
   */
  adoptStorySession: (session: Session) => void
  send: (content: string) => Promise<void>
  queueMessage: (content: string) => Promise<void>
  requestReply: () => Promise<void>
  /** 故事区旁白：只追加消息，不触发模型 */
  narrate: (content: string) => Promise<void>
  stop: () => Promise<void>
  /**
   * 重试最后一条回复（用户 2026-11-14）。
   *
   * 不新增用户消息：主进程复用失败那条 assistant 的 id 重跑，所以这里只是把气泡清空。
   * 失败（比如那条已经不是最后一条了）会把原因重新贴回气泡 + 顶部错误条。
   */
  retry: (messageId: string) => Promise<void>
  updateMessage: (messageId: string, content: string) => Promise<boolean>
  resendFrom: (messageId: string, content: string) => Promise<boolean>
  /** 删掉一条消息（失败的气泡可以清掉，不用留着看） */
  removeMessage: (messageId: string) => Promise<void>
  respondApproval: (approved: boolean, remember: boolean) => Promise<void>
  dismissError: () => void
  /**
   * 把一次失败写进顶部错误条。
   *
   * 存在的理由：模型/工作区/角色这类**选择器**点一下就写一次，失败时「什么都不发生」
   * 是最糟的反馈（用户会以为是自己没点中）。顶部错误条已经在那儿了，让它有个写入口。
   */
  fail: (message: string) => void
}

let bootstrap: Promise<void> | null = null
let wired = false

// 重发的占位 id 由主进程生成；IPC 回来前的事件按原顺序暂存。
const pendingResends = new Map<string, Array<() => void>>()
function applyOrQueue(sessionId: string, apply: () => void): void {
  const pending = pendingResends.get(sessionId)
  if (pending) pending.push(apply)
  else apply()
}
function flushResend(sessionId: string): void {
  const pending = pendingResends.get(sessionId) ?? []
  pendingResends.delete(sessionId)
  for (const apply of pending) apply()
}

/**
 * 丢弃暂存（IPC 拒绝时用）。
 * 🔴 为什么不回放：这些事件属于一个**从未安装过的占位 id**——主进程根本没起这一轮。
 *    回放给 store 只是一次「找不到就忽略」的空转，却把「handler 找不到 id 要安全忽略」
 *    变成一条隐性契约：哪天某个 handler 改成「找不到就新建」，幽灵消息就会凭空长出来。
 *    拒绝就是没有这一轮，事件一并丢掉。
 */
function dropResend(sessionId: string): void {
  pendingResends.delete(sessionId)
}

function mapSession(sessions: Session[], sessionId: string, update: (session: Session) => Session): Session[] {
  return sessions.map((session) => (session.id === sessionId ? update(session) : session))
}

function mapMessage(session: Session, messageId: string, update: (message: Message) => Message): Session {
  return {
    ...session,
    messages: session.messages.map((message) => (message.id === messageId ? update(message) : message))
  }
}

/** 思考增量：拼到 reasoning 上，**不碰 content**。正文与思考是两条独立的水流。 */
function appendReasoning(session: Session, payload: ChatReasoning): Session {
  return mapMessage(session, payload.messageId, (message) => ({
    ...message,
    reasoning: (message.reasoning ?? '') + payload.delta
  }))
}

function appendDelta(session: Session, payload: ChatDelta): Session {
  return mapMessage(session, payload.messageId, (message) => ({
    ...message,
    content: message.content + payload.delta
  }))
}

/** 广播 reducer 会改写的四个字段。抽出来是为了能脱离 zustand 单独测（A0a）。 */
export interface ChatBroadcastState {
  sessions: Session[]
  streamingId: string | null
  approval: ToolApprovalTicket | null
  error: string | null
}

/**
 * 这条广播是不是「本窗口列表里的会话」。
 *
 * 存在的理由（J-19 / X-01）：mapSession 只保护 sessions 数组，但 streamingId /
 * approval / error 是**全局标量**，handler 里原来是无条件覆盖的。
 * QQ 会话的 sessionId 不在本窗口列表里 —— 它的广播必须整体丢弃，
 * 否则用户在桌面聊天时会被 QQ 消息抢走「正在生成」状态（停止按钮消失）。
 */
export function ownedByWindow(sessions: Session[], sessionId: string): boolean {
  return sessions.some((session) => session.id === sessionId)
}

function hasMessage(sessions: Session[], payload: { sessionId: string; messageId: string }): boolean {
  return sessions.some(session => session.id === payload.sessionId && session.messages.some(message => message.id === payload.messageId))
}

export function reduceDelta(state: ChatBroadcastState, payload: ChatDelta): Partial<ChatBroadcastState> {
  if (!hasMessage(state.sessions, payload)) return state
  return {
    streamingId: payload.sessionId,
    sessions: mapSession(state.sessions, payload.sessionId, (session) => appendDelta(session, payload))
  }
}

/**
 * 思考广播。与 reduceDelta 一样要设 streamingId ——
 * 很多时候第一片事件就是思考（DeepSeek 先想几十秒才出正文），
 * 不设的话输入框在这一整段时间里不会变成「停止生成」。
 */
export function reduceReasoning(
  state: ChatBroadcastState,
  payload: ChatReasoning
): Partial<ChatBroadcastState> {
  if (!hasMessage(state.sessions, payload)) return state
  return {
    streamingId: payload.sessionId,
    sessions: mapSession(state.sessions, payload.sessionId, (session) =>
      appendReasoning(session, payload)
    )
  }
}

export function reduceDone(state: ChatBroadcastState, payload: ChatDone): Partial<ChatBroadcastState> {
  if (!hasMessage(state.sessions, payload)) return state
  return {
    streamingId: state.streamingId === payload.sessionId ? null : state.streamingId,
    approval: state.approval?.sessionId === payload.sessionId ? null : state.approval,
    sessions: mapSession(state.sessions, payload.sessionId, (session) => ({
      ...session,
      messages: session.messages.map((message) =>
        message.id === payload.messageId
          ? {
              ...message,
              content: payload.content,
              status: 'done' as const,
              // 重试成功后这条曾经写着失败原因：不清掉的话气泡会同时说「失败」和「完成」
              error: undefined,
              toolCalls: payload.toolCalls,
              // done 里的思考是主进程侧的权威全文，覆盖增量拼出来的那份，
              // 避免丢片（与 content 的处理同理）。
              ...(payload.reasoning !== undefined ? { reasoning: payload.reasoning } : {}),
              // P6：告警以 done 为准（主进程在 finally 之后才定稿，含「还原失败」这类
              // 只在收尾阶段才知道的事）。字段缺省 = 这一轮没有告警，直接清掉旧值。
              warnings: payload.warnings && payload.warnings.length > 0 ? payload.warnings : undefined
            }
          : message
      )
    }))
  }
}

export function reduceError(state: ChatBroadcastState, payload: ChatFailure): Partial<ChatBroadcastState> {
  if (!hasMessage(state.sessions, payload)) return state
  return {
    streamingId: state.streamingId === payload.sessionId ? null : state.streamingId,
    approval: state.approval?.sessionId === payload.sessionId ? null : state.approval,
    error: state.streamingId && state.streamingId !== payload.sessionId ? state.error : payload.message,
    sessions: mapSession(state.sessions, payload.sessionId, (session) => ({
      ...session,
      messages: session.messages.map((message) =>
        message.id === payload.messageId
          ? // 原因要贴在**这一条**上（用户 2026-11-14）：顶部错误条会被关掉、也会被下一条消息顶走，
            // 而气泡旁边那句「为什么没回」必须一直在，否则用户只看到一串停住的省略号。
            { ...message, status: 'error' as const, error: payload.message }
          : message
      )
    }))
  }
}

/**
 * 重试开始时先把那条气泡清空（J 系列：与 reduceDone 对称）。
 *
 * 🔴 必须在**发起 IPC 之前**清：主进程一开始跑就会推增量，增量是按 id 往正文后面拼接的。
 *    等 IPC 回来再清，第一批增量就会被抹掉（重试后前几个字凭空消失）。
 */
export function reduceRetryStart(
  state: ChatBroadcastState,
  payload: { sessionId: string; messageId: string }
): Partial<ChatBroadcastState> {
  if (!ownedByWindow(state.sessions, payload.sessionId)) return state
  return {
    streamingId: payload.sessionId,
    approval: null,
    error: null,
    sessions: mapSession(state.sessions, payload.sessionId, (session) => ({
      ...session,
      messages: session.messages.map((message) =>
        message.id === payload.messageId
          ? {
              ...message,
              content: '',
              reasoning: undefined,
              error: undefined,
              // 重试是把这一轮重跑一遍：上一轮的告警不该留在新气泡上
              warnings: undefined,
              toolCalls: [],
              status: 'streaming' as const
            }
          : message
      )
    }))
  }
}

/** 🔴 不属于本窗口时**保留当前票据**：写成「清空」会让桌面正在等的审批在 QQ 来消息时消失。 */
export function reduceApproval(state: ChatBroadcastState, ticket: ToolApprovalTicket): Partial<ChatBroadcastState> {
  if (!ownedByWindow(state.sessions, ticket.sessionId)) return state
  return { approval: ticket }
}

// Coalesce unknown terminal events, never delta fragments. Only the active session is refreshed.
// listSessions is the existing read boundary; merge exactly one row, not the returned list.
const terminalRefreshes = new Map<string, { ids: Set<string>; version: number; running: boolean; timer?: ReturnType<typeof setTimeout> }>()
function refreshUnknownTerminal(payload: ChatDone | ChatFailure): void {
  const state = useChatStore.getState()
  if (state.activeId !== payload.sessionId || !ownedByWindow(state.sessions, payload.sessionId)) return
  let entry = terminalRefreshes.get(payload.sessionId)
  if (!entry) {
    entry = { ids: new Set(), version: 0, running: false }
    terminalRefreshes.set(payload.sessionId, entry)
  }
  if (entry.ids.has(payload.messageId)) return
  entry.ids.add(payload.messageId)
  entry.version++
  const schedule = (): void => {
    if (entry!.running) return
    clearTimeout(entry!.timer)
    entry!.timer = setTimeout(() => { void run() }, 40)
  }
  const run = async (): Promise<void> => {
    const before = useChatStore.getState()
    const baseline = before.sessions.find(session => session.id === payload.sessionId)
    if (before.activeId !== payload.sessionId || !baseline) {
      terminalRefreshes.delete(payload.sessionId)
      return
    }
    const version = entry!.version
    entry!.running = true
    let invalidated = false
    const unsubscribe = useChatStore.subscribe(current => {
      if (current.activeId !== payload.sessionId || current.sessions.find(session => session.id === payload.sessionId) !== baseline) invalidated = true
    })
    try {
      const sessions = await window.nahida.chat.listSessions()
      const fresh = sessions.find(session => session.id === payload.sessionId)
      if (fresh && !invalidated && version === entry!.version) {
        useChatStore.setState(current => ({
          sessions: mapSession(current.sessions, payload.sessionId, () => fresh)
        }))
      }
    } catch { /* A failed background refresh must not overwrite local errors or messages. */ }
    finally {
      unsubscribe()
      entry!.running = false
      if (version !== entry!.version) schedule()
      else terminalRefreshes.delete(payload.sessionId)
    }
  }
  schedule()
}

export const useChatStore = create<ChatStore>()((set, get) => ({
  sessions: [],
  activeId: null,
  ready: false,
  streamingId: null,
  approval: null,
  error: null,
  draftMode: 'chat',

  setDraftMode: (mode) => set({ draftMode: mode }),

  init: async () => {
    if (!bootstrap) {
      bootstrap = (async () => {
        if (!wired) {
          wired = true

          window.nahida.chat.onDelta((payload) => {
            applyOrQueue(payload.sessionId, () => set((state) => reduceDelta(state, payload)))
          })

          window.nahida.chat.onReasoning((payload) => {
            applyOrQueue(payload.sessionId, () => set((state) => reduceReasoning(state, payload)))
          })

          window.nahida.chat.onTool((payload) => {
            applyOrQueue(payload.sessionId, () => set((state) => ({
              sessions: mapSession(state.sessions, payload.sessionId, (session) =>
                mapMessage(session, payload.messageId, (message) => ({ ...message, toolCalls: payload.calls }))
              )
            })))
          })

          window.nahida.chat.onApproval((ticket) => applyOrQueue(ticket.sessionId, () => set((state) => reduceApproval(state, ticket))))

          window.nahida.chat.onDone((payload: ChatDone) => {
            applyOrQueue(payload.sessionId, () => {
              if (!hasMessage(get().sessions, payload)) refreshUnknownTerminal(payload)
              else set((state) => reduceDone(state, payload))
            })
          })

          window.nahida.chat.onError((payload: ChatFailure) => {
            applyOrQueue(payload.sessionId, () => {
              if (!hasMessage(get().sessions, payload)) refreshUnknownTerminal(payload)
              else set((state) => reduceError(state, payload))
            })
          })
        }

        const sessions = await window.nahida.chat.listSessions()
        // 首次启动不自动建会话：留空让首页显示「选择 Chat / Agent」的入口
        set({ sessions, activeId: sessions[0]?.id ?? null, ready: true })
      })()
    }
    await bootstrap
  },

  createSession: async (input) => {
    const session = await window.nahida.chat.createSession(input)
    set((state) => ({ sessions: [session, ...state.sessions], activeId: session.id, error: null, approval: null }))
  },

  updateSession: async (patch) => {
    const activeId = get().activeId
    if (!activeId) return
    const updated = await window.nahida.chat.updateSession(activeId, patch)
    set((state) => ({
      sessions: state.sessions.map((session) => (session.id === updated.id ? updated : session))
    }))
  },

  removeSession: async (id) => {
    if (!window.confirm('删除这个对话及全部消息？此操作不可恢复。')) return
    await window.nahida.chat.deleteSession(id)
    set((state) => {
      const sessions = state.sessions.filter((s) => s.id !== id)
      const activeId = state.activeId === id ? (sessions[0] ? sessions[0].id : null) : state.activeId
      return { sessions, activeId }
    })
  },

  resync: async () => {
    const sessions = await window.nahida.chat.listSessions()
    set((state) => ({
      sessions,
      // 活动会话如果还在就保持不动，否则顺位到第一条（和删除会话的规则一致）
      activeId: sessions.some((s) => s.id === state.activeId)
        ? state.activeId
        : (sessions[0]?.id ?? null)
    }))
  },

  select: (id) => set({ activeId: id, error: null }),

  adoptStorySession: (session) =>
    set((state) => {
      const rest = state.sessions.filter((item) => item.id !== session.id)
      return { sessions: [session, ...rest], activeId: session.id, error: null, approval: null }
    }),

  send: async (content) => {
    const sessionId = get().activeId
    const text = content.trim()
    if (!sessionId || !text || pendingResends.has(sessionId)) return
    pendingResends.set(sessionId, [])
    set({ error: null, streamingId: sessionId })
    try {
      const result = await window.nahida.chat.send({ sessionId, content: text })
      set((state) => ({
        sessions: mapSession(state.sessions, sessionId, (session) => {
          const messages = session.messages.slice()
          const assistantIndex = messages.findIndex((m) => m.id === result.assistantMessage.id)
          const userIndex = messages.findIndex((m) => m.id === result.userMessage.id)
          if (assistantIndex === -1) {
            if (userIndex === -1) messages.push(result.userMessage)
            messages.push(result.assistantMessage)
            return { ...session, messages }
          }
          if (userIndex === -1) messages.splice(assistantIndex, 0, result.userMessage)
          return { ...session, messages }
        })
      }))
      flushResend(sessionId)
    } catch (error) {
      dropResend(sessionId)
      const message = error instanceof Error ? error.message : String(error)
      set({ error: message, streamingId: null })
    }
  },

  queueMessage: async (content) => {
    const { activeId: sessionId, streamingId } = get()
    const text = content.trim()
    if (!sessionId || !text || streamingId === sessionId) return
    set({ error: null })
    try {
      const message = await window.nahida.chat.queueMessage({ sessionId, content: text })
      set((state) => ({
        sessions: mapSession(state.sessions, sessionId, (session) => ({
          ...session,
          messages: session.messages.some((item) => item.id === message.id)
            ? session.messages : [...session.messages, message]
        }))
      }))
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
    }
  },

  requestReply: async () => {
    const { activeId: sessionId, streamingId } = get()
    if (!sessionId || streamingId === sessionId || pendingResends.has(sessionId)) return
    // 与中间重发共用事件暂存：极快模型的 done 也必须等占位安装后再回放。
    pendingResends.set(sessionId, [])
    set({ error: null, streamingId: sessionId, approval: null })
    try {
      const message = await window.nahida.chat.requestReply({ sessionId })
      set((state) => ({
        sessions: mapSession(state.sessions, sessionId, (session) => ({
          ...session,
          messages: session.messages.some((item) => item.id === message.id)
            ? session.messages : [...session.messages, message]
        }))
      }))
      flushResend(sessionId)
    } catch (error) {
      dropResend(sessionId)
      set({ error: error instanceof Error ? error.message : String(error), streamingId: null })
    }
  },

  narrate: async (content) => {
    const sessionId = get().activeId
    const text = content.trim()
    if (!sessionId || !text) return
    set({ error: null })
    try {
      const message = await window.nahida.chat.narrate(sessionId, text)
      set((state) => ({
        sessions: mapSession(state.sessions, sessionId, (session) => {
          if (session.messages.some((item) => item.id === message.id)) return session
          return { ...session, messages: [...session.messages, message] }
        })
      }))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      set({ error: message })
    }
  },

  stop: async () => {
    const sessionId = get().activeId
    if (!sessionId) return
    await window.nahida.chat.stop(sessionId)
    set({ streamingId: null, approval: null })
  },

  retry: async (messageId) => {
    const sessionId = get().activeId
    if (!sessionId) return
    // 先清气泡、再发 IPC（顺序见 reduceRetryStart 的注释：增量不会等我们）
    set((state) => reduceRetryStart(state, { sessionId, messageId }))
    try {
      await window.nahida.chat.retry(sessionId, messageId)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      set((state) => ({ ...reduceError(state, { sessionId, messageId, message }), error: message }))
    }
  },

  updateMessage: async (messageId, content) => {
    const sessionId = get().activeId
    if (!sessionId) return false
    try {
      const updated = await window.nahida.chat.update(sessionId, messageId, content)
      set((state) => ({
        error: null,
        sessions: mapSession(state.sessions, sessionId, (session) => ({
          ...mapMessage(session, messageId, () => updated),
          updatedAt: Math.max(Date.now(), session.updatedAt + 1)
        }))
      }))
      return true
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
      return false
    }
  },

  resendFrom: async (messageId, content) => {
    const { activeId: sessionId, streamingId } = get()
    if (!sessionId || pendingResends.has(sessionId)) return false
    if (streamingId === sessionId) {
      set({ error: '当前会话仍在生成中，先停止再重试' })
      return false
    }
    pendingResends.set(sessionId, [])
    set({ error: null, streamingId: sessionId, approval: null })
    try {
      const placeholder = await window.nahida.chat.resend(sessionId, messageId, content)
      set((state) => ({
        sessions: mapSession(state.sessions, sessionId, (session) => {
          const index = session.messages.findIndex((item) => item.id === messageId)
          if (index === -1) return session
          const messages = session.messages.slice(0, index + 1)
          messages[index] = { ...messages[index], content, error: undefined, warnings: undefined }
          return { ...session, updatedAt: Math.max(Date.now(), session.updatedAt + 1), messages: [...messages, placeholder] }
        })
      }))
      flushResend(sessionId)
      return true
    } catch (error) {
      // 拒绝＝没有这一轮：暂存事件一并丢弃，不回放（见 dropResend 的注释）。
      dropResend(sessionId)
      set({ error: error instanceof Error ? error.message : String(error), streamingId })
      return false
    }
  },

  removeMessage: async (messageId) => {
    const sessionId = get().activeId
    if (!sessionId) return
    try {
      // 顺序是「先主进程、后本地」：主进程拒绝了（比如正在生成）就别假装删掉了
      await window.nahida.chat.deleteMessage(sessionId, messageId)
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
      return
    }
    set((state) => ({
      sessions: mapSession(state.sessions, sessionId, (session) => ({
        ...session,
        messages: session.messages.filter((message) => message.id !== messageId)
      }))
    }))
  },

  respondApproval: async (approved, remember) => {
    const ticket = get().approval
    if (!ticket) return
    set({ approval: null })
    await window.nahida.tools.respond({ requestId: ticket.requestId, approved, remember })
  },

  dismissError: () => set({ error: null }),

  fail: (message) => set({ error: message })
}))

export type { ToolCallRecord }
