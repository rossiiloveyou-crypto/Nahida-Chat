import type { NahidaApi } from '@shared/api'
import { IPC } from '@shared/ipc'
import { BRIDGE_IPC } from '@shared/bridge'

declare global {
  interface Window {
    __ncPhone?: { transport: 'http'; streaming: boolean }
  }
}

const TOKEN_KEY = 'nc.phone.token'
const validToken = (value: string | null): value is string => !!value && /^[a-f0-9]{64}$/.test(value)

/** The only phone storage entry; business data remains on the host. */
export const tokenStore = {
  get(): string | null {
    const value = window.sessionStorage.getItem(TOKEN_KEY)
    if (validToken(value)) return value
    if (value !== null) window.sessionStorage.removeItem(TOKEN_KEY)
    return null
  },
  set(token: string): void {
    if (!validToken(token)) throw new Error('配对响应中的令牌无效')
    window.sessionStorage.setItem(TOKEN_KEY, token)
  },
  clear(): void { window.sessionStorage.removeItem(TOKEN_KEY) },
  consumeHash(): string | null {
    const params = new URLSearchParams(window.location.hash.slice(1))
    if (params.has('t')) {
      const token = params.get('t')
      // Strip even malformed credentials before HashRouter or later requests run.
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      if (validToken(token)) this.set(token)
    }
    return this.get()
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
  async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
    const token = tokenStore.get()
    const unauthorized = (): never => {
      // A delayed old response must not invalidate a freshly paired device.
      if (tokenStore.get() === token) { tokenStore.clear(); onUnauthorized() }
      throw new PhoneUnauthorizedError()
    }
    if (!token) return unauthorized()
    const response = await window.fetch('/api/invoke', {
      method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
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
  // P2 has no event transport. P3 replaces these nine placeholders.
  const emptySubscription = (_handler: unknown): (() => void) => () => {}
  const api: NahidaApi = {
    initialTheme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    phone: {
      status: () => invoke(IPC.phoneStatus),
      control: (command) => invoke(IPC.phoneControl, command)
    },
    transfer: {
      pickImport: () => invoke(IPC.transferPickImport),
      import: (request) => invoke(IPC.transferImport, request),
      export: (request) => invoke(IPC.transferExport, request)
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
      onModelProgress: (handler: (progress: import("@shared/types").MemoryModelProgress) => void) => emptySubscription(handler),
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
      onDelta: (handler) => emptySubscription(handler),
      onReasoning: (handler) => emptySubscription(handler),
      onTool: (handler) => emptySubscription(handler),
      onApproval: (handler) => emptySubscription(handler),
      onDone: (handler) => emptySubscription(handler),
      onError: (handler) => emptySubscription(handler)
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
      onEvent: (handler) => emptySubscription(handler)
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
      onEmbeddingProgress: (handler) => emptySubscription(handler),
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
  window.__ncPhone = { transport: 'http', streaming: false }
  return api
}
