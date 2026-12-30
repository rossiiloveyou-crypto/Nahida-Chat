import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { NahidaApi } from '@shared/api'
import { IPC } from '@shared/ipc'
import { BRIDGE_IPC } from '@shared/bridge'

function subscribe<T>(channel: string, handler: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T): void => handler(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.off(channel, listener)
  }
}

/**
 * 初始主题：由主进程通过 additionalArguments 注入，preload 同步解析。
 *
 * 为什么走 preload 而不是异步 IPC：渲染层必须在 createRoot 之前决定
 * <html data-theme>，异步拿会造成"先画浅色一帧再变深色"——就是要治的白闪。
 * 缺省按 light，绝不猜 dark。
 */
function readInitialTheme(): 'light' | 'dark' {
  const prefix = '--nahida-theme='
  const argv = Array.isArray(process.argv) ? process.argv : []
  const hit = argv.find((item) => typeof item === 'string' && item.startsWith(prefix))
  const value = hit ? hit.slice(prefix.length) : ''
  return value === 'dark' ? 'dark' : 'light'
}

const api: NahidaApi = {
  initialTheme: readInitialTheme(),
  phone: {
    status: () => ipcRenderer.invoke(IPC.phoneStatus),
    control: (command) => ipcRenderer.invoke(IPC.phoneControl, command)
  },
  transfer: {
    pickImport: () => ipcRenderer.invoke(IPC.transferPickImport),
    import: (request) => ipcRenderer.invoke(IPC.transferImport, request),
    export: (request) => ipcRenderer.invoke(IPC.transferExport, request)
  },
  app: {
    info: () => ipcRenderer.invoke(IPC.appInfo)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    save: (patch) => ipcRenderer.invoke(IPC.settingsSave, patch)
  },
  modelProfiles: {
    list: () => ipcRenderer.invoke(IPC.modelProfileList),
    save: (draft) => ipcRenderer.invoke(IPC.modelProfileSave, draft),
    remove: (id) => ipcRenderer.invoke(IPC.modelProfileDelete, id),
    setDefault: (id) => ipcRenderer.invoke(IPC.modelProfileSetDefault, id),
    test: (request) => ipcRenderer.invoke(IPC.modelProfileTest, request),
    discover: (request) => ipcRenderer.invoke(IPC.modelDiscover, request)
  },
  prompts: {
    library: () => ipcRenderer.invoke(IPC.promptLibrary),
    openLibrary: () => ipcRenderer.invoke(IPC.promptOpen),
    openUserRoot: () => ipcRenderer.invoke(IPC.promptOpenUserRoot),
    openCharacter: (characterId) => ipcRenderer.invoke(IPC.promptOpenCharacter, characterId)
  },
  // 显示层正则（P3）：**只读**转发。渲染层拿不到 fs，脚本清单只能从这里来。
  regex: {
    listScripts: (request) => ipcRenderer.invoke(IPC.regexListScripts, request),
    scriptsState: (request) => ipcRenderer.invoke(IPC.regexScriptsState, request)
  },
  // P2：只转发桥接进程与日志操作，Node 能力留在主进程。
  bridge: {
    health: () => ipcRenderer.invoke(BRIDGE_IPC.health),
    openSt: (config) => ipcRenderer.invoke(BRIDGE_IPC.openSt, config),
    stopSt: () => ipcRenderer.invoke(BRIDGE_IPC.stopSt),
    openLog: () => ipcRenderer.invoke(BRIDGE_IPC.openLog),
    override: {
      get: () => ipcRenderer.invoke(BRIDGE_IPC.overrideGet),
      save: (text) => ipcRenderer.invoke(BRIDGE_IPC.overrideSave, text)
    }
  },
  tools: {
    list: () => ipcRenderer.invoke(IPC.toolList),
    respond: (reply) => ipcRenderer.invoke(IPC.toolRespond, reply)
  },
  workspaces: {
    list: () => ipcRenderer.invoke(IPC.workspaceList),
    save: (draft) => ipcRenderer.invoke(IPC.workspaceSave, draft),
    remove: (id) => ipcRenderer.invoke(IPC.workspaceDelete, id),
    setActive: (id) => ipcRenderer.invoke(IPC.workspaceSetActive, id),
    pickDirectory: () => ipcRenderer.invoke(IPC.workspacePickDir),
    open: (id) => ipcRenderer.invoke(IPC.workspaceOpen, id)
  },
  memory: {
    status: () => ipcRenderer.invoke(IPC.memoryStatus),
    list: () => ipcRenderer.invoke(IPC.memoryList),
    save: (draft) => ipcRenderer.invoke(IPC.memorySave, draft),
    remove: (id) => ipcRenderer.invoke(IPC.memoryDelete, id),
    clear: () => ipcRenderer.invoke(IPC.memoryClear),
    recall: (query) => ipcRenderer.invoke(IPC.memoryRecall, query),
    openModelDir: () => ipcRenderer.invoke(IPC.memoryOpenModel),
    downloadModel: () => ipcRenderer.invoke(IPC.memoryDownloadModel),
    onModelProgress: (handler: (progress: import("@shared/types").MemoryModelProgress) => void) => subscribe(IPC.memoryModelProgress, handler),
    users: () => ipcRenderer.invoke(IPC.memoryUsers),
    userDetail: (userId) => ipcRenderer.invoke(IPC.memoryUserDetail, userId),
    userEntries: (userId, personaId) => ipcRenderer.invoke(IPC.memoryUserEntries, userId, personaId),
    deleteUser: (userId) => ipcRenderer.invoke(IPC.memoryDeleteUser, userId),
    deletePersona: (userId, personaId) => ipcRenderer.invoke(IPC.memoryDeletePersona, userId, personaId),
    openDir: () => ipcRenderer.invoke(IPC.memoryOpenDir)
  },
  wipe: {
    preview: () => ipcRenderer.invoke(IPC.wipePreview),
    captcha: () => ipcRenderer.invoke(IPC.wipeCaptcha),
    execute: (code) => ipcRenderer.invoke(IPC.wipeExecute, { code })
  },
  summary: {
    status: () => ipcRenderer.invoke(IPC.summaryStatus),
    retry: (sessionId) => ipcRenderer.invoke(IPC.summaryRetry, sessionId),
    forget: (sessionId) => ipcRenderer.invoke(IPC.summaryForget, sessionId),
    clear: () => ipcRenderer.invoke(IPC.summaryClear)
  },
  chat: {
    listSessions: () => ipcRenderer.invoke(IPC.chatList),
    createSession: (input) => ipcRenderer.invoke(IPC.chatCreate, input),
    updateSession: (id, patch) => ipcRenderer.invoke(IPC.chatUpdate, id, patch),
    deleteSession: (id) => ipcRenderer.invoke(IPC.chatDelete, id),
    send: (input) => ipcRenderer.invoke(IPC.chatSend, input),
    queueMessage: (input) => ipcRenderer.invoke(IPC.chatQueueMessage, input),
    requestReply: (input) => ipcRenderer.invoke(IPC.chatRequestReply, input),
    narrate: (sessionId, content) => ipcRenderer.invoke(IPC.chatNarrate, sessionId, content),
    stop: (sessionId) => ipcRenderer.invoke(IPC.chatStop, sessionId),
    retry: (sessionId, messageId) => ipcRenderer.invoke(IPC.chatRetry, sessionId, messageId),
    update: (sessionId, messageId, content) =>
      ipcRenderer.invoke(IPC.chatUpdateMessage, sessionId, messageId, content),
    resend: (sessionId, messageId, content) =>
      ipcRenderer.invoke(IPC.chatResend, sessionId, messageId, content),
    deleteMessage: (sessionId, messageId) =>
      ipcRenderer.invoke(IPC.chatDeleteMessage, sessionId, messageId),
    onDelta: (handler) => subscribe(IPC.chatDelta, handler),
    onReasoning: (handler) => subscribe(IPC.chatReasoning, handler),
    onTool: (handler) => subscribe(IPC.chatTool, handler),
    onApproval: (handler) => subscribe(IPC.chatApproval, handler),
    onDone: (handler) => subscribe(IPC.chatDone, handler),
    onError: (handler) => subscribe(IPC.chatError, handler)
  },
  qq: {
    status: () => ipcRenderer.invoke(IPC.qqStatus),
    processes: () => ipcRenderer.invoke(IPC.qqProcesses),
    load: (pid) => ipcRenderer.invoke(IPC.qqLoad, pid),
    unload: (pid) => ipcRenderer.invoke(IPC.qqUnload, pid),
    restart: () => ipcRenderer.invoke(IPC.qqRestart),
    getSettings: () => ipcRenderer.invoke(IPC.qqSettingsGet),
    saveSettings: (patch) => ipcRenderer.invoke(IPC.qqSettingsSave, patch),
    logs: (limit) => ipcRenderer.invoke(IPC.qqLogs, limit),
    onEvent: (handler) => subscribe(IPC.qqEvent, handler)
  },
  channels: {
    config: () => ipcRenderer.invoke(IPC.channelsConfig),
    setGates: (patch) => ipcRenderer.invoke(IPC.channelsGates, patch),
    saveAccount: (draft) => ipcRenderer.invoke(IPC.channelsAccount, draft),
    removeAccount: (userId) => ipcRenderer.invoke(IPC.channelsRemoveAccount, userId),
    saveGroup: (draft) => ipcRenderer.invoke(IPC.channelsGroup, draft),
    removeGroup: (chatId) => ipcRenderer.invoke(IPC.channelsRemoveGroup, chatId),
    rememberUin: (uin) => ipcRenderer.invoke(IPC.channelsUin, uin),
    sessions: () => ipcRenderer.invoke(IPC.channelsSessions),
    status: () => ipcRenderer.invoke(IPC.channelsStatus)
  },
  // P8：旁听库只有这四个只读入口。**没有** clear / delete —— 见 PHASE-8 §4.6。
  // P4：故事区。四个入口都是 invoke；删除的确认参数由调用方显式给。
  story: {
    recallStatus: () => ipcRenderer.invoke(IPC.storyRecallStatus),
    rebuildArchive: (storyId) => ipcRenderer.invoke(IPC.storyRebuildArchive, storyId),
    backfillEmbeddings: (cancel) => ipcRenderer.invoke(IPC.storyBackfillEmbeddings, cancel),
    onEmbeddingProgress: (handler) => subscribe(IPC.storyEmbeddingProgress, handler),
    list: () => ipcRenderer.invoke(IPC.storyList),
    create: (draft) => ipcRenderer.invoke(IPC.storyCreate, draft),
    get: (storyId) => ipcRenderer.invoke(IPC.storyGet, storyId),
    remove: (storyId, opts) => ipcRenderer.invoke(IPC.storyDelete, storyId, opts),
    // P6：分支树四条
    branches: (storyId) => ipcRenderer.invoke(IPC.storyBranches, storyId),
    derive: (draft) => ipcRenderer.invoke(IPC.storyDerive, draft),
    switchBranch: (storyId, branchId) => ipcRenderer.invoke(IPC.storySwitch, storyId, branchId),
    removeBranch: (storyId, branchId) => ipcRenderer.invoke(IPC.storyBranchDelete, storyId, branchId),
    // P7：会话视口 / 检索 / meta 与画像 / 目录选择
    session: (storyId, branchId) => ipcRenderer.invoke(IPC.storySession, storyId, branchId),
    search: (storyId, query) => ipcRenderer.invoke(IPC.storySearch, storyId, query),
    updateMeta: (storyId, patch) => ipcRenderer.invoke(IPC.storyUpdateMeta, storyId, patch),
    profileGet: (storyId) => ipcRenderer.invoke(IPC.storyProfileGet, storyId),
    profileSave: (storyId, text) => ipcRenderer.invoke(IPC.storyProfileSave, storyId, text),
    pickWorldbookDir: () => ipcRenderer.invoke(IPC.storyPickWorldbookDir),
    // P8：故事长期记忆（该区自己的库）
    memoryList: (storyId) => ipcRenderer.invoke(IPC.storyMemoryList, storyId),
    memoryDelete: (storyId, id) => ipcRenderer.invoke(IPC.storyMemoryDelete, storyId, id),
    memoryClear: (storyId) => ipcRenderer.invoke(IPC.storyMemoryClear, storyId)
  },
  // P9：世界书编写器（写 worldbook/*.md；原子写 + .bak + 路径守卫都在主进程）
  worldbook: {
    knownDirs: () => ipcRenderer.invoke(IPC.worldbookKnownDirs),
    list: (target) => ipcRenderer.invoke(IPC.worldbookList, target),
    add: (dir, file, draft) => ipcRenderer.invoke(IPC.worldbookAdd, dir, file, draft),
    update: (dir, file, id, draft, fallbackTitle) =>
      ipcRenderer.invoke(IPC.worldbookUpdate, dir, file, id, draft, fallbackTitle),
    remove: (dir, file, id, fallbackTitle) =>
      ipcRenderer.invoke(IPC.worldbookRemove, dir, file, id, fallbackTitle),
    create: (dir) => ipcRenderer.invoke(IPC.worldbookCreate, dir),
    pickDir: () => ipcRenderer.invoke(IPC.worldbookPickDir),
    pickFile: () => ipcRenderer.invoke(IPC.worldbookPickFile),
    duplicates: (dir, file, keywords, excludeId) =>
      ipcRenderer.invoke(IPC.worldbookDuplicates, dir, file, keywords, excludeId)
  },
  observe: {
    status: () => ipcRenderer.invoke(IPC.observeStatus),
    conversations: () => ipcRenderer.invoke(IPC.observeConversations),
    tail: (payload) => ipcRenderer.invoke(IPC.observeTail, payload),
    openDir: () => ipcRenderer.invoke(IPC.observeOpenDir)
  }
}

contextBridge.exposeInMainWorld('nahida', api)
