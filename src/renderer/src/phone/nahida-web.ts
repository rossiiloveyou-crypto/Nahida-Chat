import type { NahidaApi } from '@shared/api'
import type { ExportRequest } from '@shared/transfer'
import { IPC } from '@shared/ipc'
import { BRIDGE_IPC } from '@shared/bridge'
import { PHONE_PUSH_CHANNELS } from '@shared/phone'

declare global {
  interface Window {
    __ncPhone?: { transport: 'http'; streaming: boolean; downloadExport: (request: ExportRequest) => Promise<void> }
  }
}

const TOKEN_KEY = 'nc.phone.token'
const validToken = (value: string | null): value is string => !!value && /^[a-f0-9]{64}$/.test(value)

/** Legacy/hash credentials are transient, then exchanged for an HttpOnly cookie. */
let transientToken: string | null = null
export const tokenStore = {
  get(): string | null { return transientToken },
  set(token: string): void {
    if (!validToken(token)) throw new Error('配对响应中的令牌无效')
    transientToken = token
  },
  clear(): void { transientToken = null; window.sessionStorage.removeItem(TOKEN_KEY) },
  consumeHash(): string | null {
    const legacy = window.sessionStorage.getItem(TOKEN_KEY)
    window.sessionStorage.removeItem(TOKEN_KEY)
    if (validToken(legacy)) this.set(legacy)
    const params = new URLSearchParams(window.location.hash.slice(1))
    if (params.has('t')) {
      const token = params.get('t')
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      if (validToken(token)) this.set(token)
    }
    return this.get()
  },
  async establishSession(): Promise<void> {
    const token = this.get()
    if (!token) return
    const response = await window.fetch('/api/session', {
      method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: token ? { Authorization: 'Bearer ' + token } : {}
    })
    this.clear()
    if (response.status === 401) throw new PhoneUnauthorizedError()
    if (!response.ok) throw new PhoneHttpError(response.status, 'session_failed', '手机连接认证失败')
  }
}

export class PhoneHttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
    this.name = 'PhoneHttpError'
  }
}
export class PhoneUnsupportedError extends PhoneHttpError {
  constructor(readonly channel: string, readonly reason: string) {
    super(403, 'unsupported', reason)
    this.name = 'PhoneUnsupportedError'
  }
}
export class PhoneUnauthorizedError extends PhoneHttpError {
  constructor() { super(401, 'unauthorized', '配对已失效，请重新配对'); this.name = 'PhoneUnauthorizedError' }
}
export class PhoneRateLimitError extends PhoneHttpError {
  constructor(readonly retryAfter: string | null) {
    super(429, 'rate_limited', '请求过于频繁，请稍后重试')
    this.name = 'PhoneRateLimitError'
  }
}

/** Explicit method-to-channel table, equivalent to preload including argument adapters. */
export function createWebNahidaApi(onUnauthorized: () => void = () => {}): NahidaApi {
  const listeners = new Map<string, Set<(payload: any) => void>>()
  let source: EventSource | undefined
  let connecting: Promise<void> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let cancelOpen: (() => void) | undefined
  let epoch = 0, failures = 0
  let authorized = true
  const disconnect = (): void => {
    epoch++
    source?.close(); source = undefined
    if (retry !== undefined) clearTimeout(retry)
    retry = undefined
    cancelOpen?.(); cancelOpen = undefined
    connecting = undefined
  }
  const invalidate = (token: string | null): void => {
    if (tokenStore.get() !== token) return
    authorized = false; disconnect(); tokenStore.clear(); onUnauthorized()
  }
  const schedule = (): void => {
    if (!listeners.size || retry !== undefined || !authorized) return
    const delay = Math.min(30_000, 1000 * 2 ** Math.min(failures++, 5))
    retry = setTimeout(() => { retry = undefined; void connect().catch(() => {}) }, delay)
  }
  const connect = (): Promise<void> => {
    if (source?.readyState === 1) return Promise.resolve()
    if (connecting) return connecting
    if (retry !== undefined) { clearTimeout(retry); retry = undefined }
    const version = epoch, token = tokenStore.get()
    const current = (): boolean => version === epoch && tokenStore.get() === token && listeners.size > 0
    const task = (async (): Promise<void> => {
      const response = await window.fetch('/api/ticket', {
        method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
        headers: token ? { Authorization: 'Bearer ' + token } : {}
      })
      if (!current()) return
      if (response.status === 401 || response.status === 403) {
        invalidate(token); throw new PhoneUnauthorizedError()
      }
      if (!response.ok) throw new PhoneHttpError(response.status, 'ticket_failed', '手机流式连接暂时中断')
      const ticket = await response.json() as { ticket?: string }
      if (!current()) return
      if (typeof ticket.ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket.ticket)) throw new Error('Invalid stream ticket')
      await new Promise<void>((resolve, reject) => {
        const events = new window.EventSource('/api/events?ticket=' + encodeURIComponent(ticket.ticket!))
        source = events
        let opened = false
        const timer = setTimeout(() => fail(), 10_000)
        const fail = (): void => {
          clearTimeout(timer); events.close()
          if (source === events) source = undefined
          if (!opened) reject(new Error('Stream disconnected'))
          if (current()) schedule()
        }
        cancelOpen = () => { clearTimeout(timer); events.close(); resolve() }
        events.onopen = () => {
          if (!current()) { events.close(); resolve(); return }
          clearTimeout(timer); opened = true; failures = 0; cancelOpen = undefined; resolve()
        }
        events.onmessage = (event: MessageEvent<string>) => {
          if (!current()) return
          try {
            const value: unknown = JSON.parse(event.data)
            if (!value || typeof value !== 'object') return
            const envelope = value as { channel?: unknown; payload?: unknown }
            if (typeof envelope.channel !== 'string' || !PHONE_PUSH_CHANNELS.includes(envelope.channel)) return
            for (const handler of [...(listeners.get(envelope.channel) ?? [])]) {
              try { handler(envelope.payload) } catch { /* One subscriber cannot starve another. */ }
            }
          } catch { /* Ignore malformed frames, keeping the authenticated connection alive. */ }
        }
        // Native retry would reuse a spent ticket; every retry must mint a fresh one.
        events.onerror = fail
      })
    })()
    connecting = task
    void task.finally(() => { if (connecting === task) connecting = undefined }).catch(() => {
      if (current()) schedule()
    })
    return task
  }
  const subscribe = <T>(channel: string, handler: (payload: T) => void): (() => void) => {
    let handlers = listeners.get(channel)
    if (!handlers) { handlers = new Set(); listeners.set(channel, handlers) }
    handlers.add(handler)
    void connect().catch(() => {})
    let removed = false
    return () => {
      if (removed) return
      removed = true; handlers!.delete(handler)
      if (!handlers!.size) listeners.delete(channel)
      if (!listeners.size) disconnect()
    }
  }
  window.addEventListener?.('pagehide', disconnect)
  window.addEventListener?.('pageshow', () => { if (listeners.size) void connect().catch(() => {}) })
  async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
    const token = tokenStore.get()
    const unauthorized = (): never => {
      // A delayed old response must not invalidate a freshly paired device.
      invalidate(token)
      throw new PhoneUnauthorizedError()
    }
    if (!authorized) return unauthorized()
    // Await SSE admission before handlers can emit their first delta/progress.
    if (listeners.size) await connect()
    const response = await window.fetch('/api/invoke', {
      method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify({ channel, args })
    })
    if (response.status === 401) return unauthorized()
    if (response.status === 429) throw new PhoneRateLimitError(response.headers.get('Retry-After'))
    const payload: unknown = await response.json()
    if (!response.ok) {
      const error = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
      if (response.status === 403 && error.error === 'unsupported') {
        throw new PhoneUnsupportedError(channel, typeof error.reason === 'string' && error.reason ? error.reason : '该功能暂未开放给手机')
      }
      throw new PhoneHttpError(response.status, typeof error.error === 'string' ? error.error : 'request_failed', '手机连接请求失败（' + response.status + '）')
    }
    return payload as T
  }
  const api: NahidaApi = {
    initialTheme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    phone: {
      status: () => invoke(IPC.phoneStatus),
      control: (command) => invoke(IPC.phoneControl, command)
    },
    transfer: {
      pickImport: () => invoke(IPC.transferPickImport),
      import: (request) => invoke(IPC.transferImport, request),
      export: async () => { throw new PhoneUnsupportedError(IPC.transferExport, '请使用手机下载按钮保存对话') }
    },
    app: {
      info: () => invoke(IPC.appInfo)
    },
    settings: {
      get: () => invoke(IPC.settingsGet),
      save: (patch) => invoke(IPC.settingsSave, patch)
    },
    modelProfiles: {
      list: () => invoke(IPC.modelProfileList),
      save: (draft) => invoke(IPC.modelProfileSave, draft),
      remove: (id) => invoke(IPC.modelProfileDelete, id),
      setDefault: (id) => invoke(IPC.modelProfileSetDefault, id),
      test: (request) => invoke(IPC.modelProfileTest, request),
      discover: (request) => invoke(IPC.modelDiscover, request)
    },
    prompts: {
      library: () => invoke(IPC.promptLibrary),
      openLibrary: () => invoke(IPC.promptOpen),
      openUserRoot: () => invoke(IPC.promptOpenUserRoot),
      openCharacter: (characterId) => invoke(IPC.promptOpenCharacter, characterId)
    },
    regex: {
      listScripts: (request) => invoke(IPC.regexListScripts, request),
      scriptsState: (request) => invoke(IPC.regexScriptsState, request)
    },
    bridge: {
      health: () => invoke(BRIDGE_IPC.health),
      openSt: (config) => invoke(BRIDGE_IPC.openSt, config),
      stopSt: () => invoke(BRIDGE_IPC.stopSt),
      openLog: () => invoke(BRIDGE_IPC.openLog),
      override: {
        get: () => invoke(BRIDGE_IPC.overrideGet),
        save: (text) => invoke(BRIDGE_IPC.overrideSave, text)
      }
    },
    tools: {
      list: () => invoke(IPC.toolList),
      respond: (reply) => invoke(IPC.toolRespond, reply)
    },
    workspaces: {
      list: () => invoke(IPC.workspaceList),
      save: (draft) => invoke(IPC.workspaceSave, draft),
      remove: (id) => invoke(IPC.workspaceDelete, id),
      setActive: (id) => invoke(IPC.workspaceSetActive, id),
      pickDirectory: () => invoke(IPC.workspacePickDir),
      open: (id) => invoke(IPC.workspaceOpen, id)
    },
    memory: {
      status: () => invoke(IPC.memoryStatus),
      list: () => invoke(IPC.memoryList),
      save: (draft) => invoke(IPC.memorySave, draft),
      remove: (id) => invoke(IPC.memoryDelete, id),
      clear: () => invoke(IPC.memoryClear),
      recall: (query) => invoke(IPC.memoryRecall, query),
      openModelDir: () => invoke(IPC.memoryOpenModel),
      downloadModel: () => invoke(IPC.memoryDownloadModel),
      onModelProgress: (handler: (progress: import("@shared/types").MemoryModelProgress) => void) => subscribe(IPC.memoryModelProgress, handler),
      users: () => invoke(IPC.memoryUsers),
      userDetail: (userId) => invoke(IPC.memoryUserDetail, userId),
      userEntries: (userId, personaId) => invoke(IPC.memoryUserEntries, userId, personaId),
      deleteUser: (userId) => invoke(IPC.memoryDeleteUser, userId),
      deletePersona: (userId, personaId) => invoke(IPC.memoryDeletePersona, userId, personaId),
      openDir: () => invoke(IPC.memoryOpenDir)
    },
    wipe: {
      preview: () => invoke(IPC.wipePreview),
      captcha: () => invoke(IPC.wipeCaptcha),
      execute: (code) => invoke(IPC.wipeExecute, { code })
    },
    summary: {
      status: () => invoke(IPC.summaryStatus),
      retry: (sessionId) => invoke(IPC.summaryRetry, sessionId),
      forget: (sessionId) => invoke(IPC.summaryForget, sessionId),
      clear: () => invoke(IPC.summaryClear)
    },
    chat: {
      listSessions: () => invoke(IPC.chatList),
      createSession: (input) => invoke(IPC.chatCreate, input),
      updateSession: (id, patch) => invoke(IPC.chatUpdate, id, patch),
      deleteSession: (id) => invoke(IPC.chatDelete, id),
      send: (input) => invoke(IPC.chatSend, input),
      queueMessage: (input) => invoke(IPC.chatQueueMessage, input),
      requestReply: (input) => invoke(IPC.chatRequestReply, input),
      narrate: (sessionId, content) => invoke(IPC.chatNarrate, sessionId, content),
      stop: (sessionId) => invoke(IPC.chatStop, sessionId),
      retry: (sessionId, messageId) => invoke(IPC.chatRetry, sessionId, messageId),
      update: (sessionId, messageId, content) =>
        invoke(IPC.chatUpdateMessage, sessionId, messageId, content),
      resend: (sessionId, messageId, content) =>
        invoke(IPC.chatResend, sessionId, messageId, content),
      deleteMessage: (sessionId, messageId) =>
        invoke(IPC.chatDeleteMessage, sessionId, messageId),
      onDelta: (handler) => subscribe(IPC.chatDelta, handler),
      onReasoning: (handler) => subscribe(IPC.chatReasoning, handler),
      onTool: (handler) => subscribe(IPC.chatTool, handler),
      onApproval: (handler) => subscribe(IPC.chatApproval, handler),
      onDone: (handler) => subscribe(IPC.chatDone, handler),
      onError: (handler) => subscribe(IPC.chatError, handler)
    },
    qq: {
      status: () => invoke(IPC.qqStatus),
      processes: () => invoke(IPC.qqProcesses),
      load: (pid) => invoke(IPC.qqLoad, pid),
      unload: (pid) => invoke(IPC.qqUnload, pid),
      restart: () => invoke(IPC.qqRestart),
      getSettings: () => invoke(IPC.qqSettingsGet),
      saveSettings: (patch) => invoke(IPC.qqSettingsSave, patch),
      logs: (limit) => invoke(IPC.qqLogs, limit),
      onEvent: (handler) => subscribe(IPC.qqEvent, handler)
    },
    channels: {
      config: () => invoke(IPC.channelsConfig),
      setGates: (patch) => invoke(IPC.channelsGates, patch),
      saveAccount: (draft) => invoke(IPC.channelsAccount, draft),
      removeAccount: (userId) => invoke(IPC.channelsRemoveAccount, userId),
      saveGroup: (draft) => invoke(IPC.channelsGroup, draft),
      removeGroup: (chatId) => invoke(IPC.channelsRemoveGroup, chatId),
      rememberUin: (uin) => invoke(IPC.channelsUin, uin),
      sessions: () => invoke(IPC.channelsSessions),
      status: () => invoke(IPC.channelsStatus)
    },
    story: {
      recallStatus: () => invoke(IPC.storyRecallStatus),
      rebuildArchive: (storyId) => invoke(IPC.storyRebuildArchive, storyId),
      backfillEmbeddings: (cancel) => invoke(IPC.storyBackfillEmbeddings, cancel),
      onEmbeddingProgress: (handler) => subscribe(IPC.storyEmbeddingProgress, handler),
      list: () => invoke(IPC.storyList),
      create: (draft) => invoke(IPC.storyCreate, draft),
      get: (storyId) => invoke(IPC.storyGet, storyId),
      remove: (storyId, opts) => invoke(IPC.storyDelete, storyId, opts),
      branches: (storyId) => invoke(IPC.storyBranches, storyId),
      derive: (draft) => invoke(IPC.storyDerive, draft),
      switchBranch: (storyId, branchId) => invoke(IPC.storySwitch, storyId, branchId),
      removeBranch: (storyId, branchId) => invoke(IPC.storyBranchDelete, storyId, branchId),
      session: (storyId, branchId) => invoke(IPC.storySession, storyId, branchId),
      search: (storyId, query) => invoke(IPC.storySearch, storyId, query),
      updateMeta: (storyId, patch) => invoke(IPC.storyUpdateMeta, storyId, patch),
      profileGet: (storyId) => invoke(IPC.storyProfileGet, storyId),
      profileSave: (storyId, text) => invoke(IPC.storyProfileSave, storyId, text),
      pickWorldbookDir: () => invoke(IPC.storyPickWorldbookDir),
      memoryList: (storyId) => invoke(IPC.storyMemoryList, storyId),
      memoryDelete: (storyId, id) => invoke(IPC.storyMemoryDelete, storyId, id),
      memoryClear: (storyId) => invoke(IPC.storyMemoryClear, storyId)
    },
    worldbook: {
      knownDirs: () => invoke(IPC.worldbookKnownDirs),
      list: (target) => invoke(IPC.worldbookList, target),
      add: (dir, file, draft) => invoke(IPC.worldbookAdd, dir, file, draft),
      update: (dir, file, id, draft, fallbackTitle) =>
        invoke(IPC.worldbookUpdate, dir, file, id, draft, fallbackTitle),
      remove: (dir, file, id, fallbackTitle) =>
        invoke(IPC.worldbookRemove, dir, file, id, fallbackTitle),
      create: (dir) => invoke(IPC.worldbookCreate, dir),
      pickDir: () => invoke(IPC.worldbookPickDir),
      pickFile: () => invoke(IPC.worldbookPickFile),
      duplicates: (dir, file, keywords, excludeId) =>
        invoke(IPC.worldbookDuplicates, dir, file, keywords, excludeId)
    },
    observe: {
      status: () => invoke(IPC.observeStatus),
      conversations: () => invoke(IPC.observeConversations),
      tail: (payload) => invoke(IPC.observeTail, payload),
      openDir: () => invoke(IPC.observeOpenDir)
    }
  }
  const downloadExport = async (request: ExportRequest): Promise<void> => {
    const token = tokenStore.get()
    if (!authorized) { invalidate(token); throw new PhoneUnauthorizedError() }
    const response = await window.fetch('/api/export/ticket', {
      method: 'POST', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(request)
    })
    if (response.status === 401) { invalidate(token); throw new PhoneUnauthorizedError() }
    if (response.status === 429) throw new PhoneRateLimitError(response.headers.get('Retry-After'))
    const payload = await response.json() as { ticket?: string; reason?: string }
    if (!response.ok) throw new PhoneHttpError(response.status, 'export_ticket_failed', payload.reason || '申请下载票据失败')
    if (tokenStore.get() !== token) throw new PhoneUnauthorizedError()
    if (!validToken(payload.ticket ?? null)) throw new Error('下载票据无效')
    // Navigation delegates the response to the browser download manager; no Blob or storage.
    window.location.assign('/api/export?ticket=' + encodeURIComponent(payload.ticket!))
  }
  window.__ncPhone = { transport: 'http', streaming: true, downloadExport }
  return api
}
