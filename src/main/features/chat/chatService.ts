import { randomUUID } from 'node:crypto'
import type { RequestReplyInput } from '@shared/api'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'
import { DEFAULT_SESSION_TITLE, MAX_TOOL_TURNS } from '@shared/constants'
import { isChannelSessionId, parseChannelKey } from '@shared/channels'
import type {
  ChatDelta,
  ChatDone,
  ChatToolUpdate,
  ConversationMode,
  CreateSessionInput,
  ImportedFrom,
  Message,
  PersonaHistoryEntry,
  SendInput,
  SendResult,
  Session,
  Settings,
  ToolScope,
  UpdateSessionInput
} from '@shared/types'
import type { ToolCallRecord } from '@shared/tools'
import { createProvider } from '../llm'
import type { LlmMessage } from '../llm'
import type { ChatSink, ChatTurnOutcome, WindowLike } from './sink'
import { windowSink } from './sink'
import { permissionGate } from '../tools/permission'
import { channelToolVerdict } from '../channels/toolGate'
import { definitionOf, executeTool, listDefinitions } from '../tools/registry'
import { resolveToolSupply } from '../tools/capability'
import { clockNotice } from '../tools/clock'
import { promptStore } from '../prompt/promptStore'
import { memoryService } from '../rag'
import { summaryService } from '../summary/service'
import { storyArchiveService } from '../rag/storyArchive'
import { DEFAULT_PERSONA_ID, ROOT_USER_ID } from '@shared/persona'
import type { PersonaIdentity } from '@shared/persona'
import { storyMemory } from '../story/memory'
import { isStoryId, resolveWorldbookDir, storyDir, storyProfilePath } from '../story/paths'
import { memoryRouteOf } from '../story/route'
import type { MemoryRoute } from '../story/route'
import { branchVisibility } from '../story/visibility'
import { storyStore } from '../story/store'
import { STORY_WORLDBOOK_MODE_DEFAULT } from '@shared/story'
import type { StoryMeta, StoryWorldbookMode } from '@shared/story'
import {
  defaultChannelWorkspaceDir,
  resolveProfile,
  resolveWorkspace,
  settingsStore
} from '../settings/settingsStore'
import { bridgeEligible, toBridgeMessages, toBridgeSystemPrompts } from '../bridge/router'
import { bridgeStream } from '../bridge/stream'
import { allocateBridgeBudget, estimateBridgeTokens } from '../bridge/budget'
import { BridgeFailure } from '@shared/bridge'
import type { BridgePrepareBudget } from '@shared/bridge'

/**
 * `promptStore.compose()` 的 story 入参形状（P5）。
 * 🔴 与装配层同形但**不是同一个类型**：装配层不 import chatService（否则反向依赖）。
 */
interface StoryPrompt {
  /** 已解析的剧本世界书绝对目录；null = 没配 */
  worldbookDir: string | null
  worldbookMode: StoryWorldbookMode
  /** 已读出的故事画像正文；空串 = 没有 */
  profile: string
  /** P8：背景与剧本设定正文；空串 = 没填 */
  background: string
}

/**
 * 对话内核（主进程侧）。
 * 职责：会话生命周期、落库、调用模型适配器、跑"模型要工具 -> 审批 -> 执行 -> 继续"的循环。
 * 渲染进程不持有真实数据源，只做展示与交互。
 */
class ChatService {
  private sessions: Session[] = []
  private loaded = false
  private historyReadFailed = false
  private importSnapshot: Session[] | null = null
  private readonly inflight = new Map<string, AbortController>()
  /**
   * 正在跑的那一轮（按会话 id）。
   *
   * 存在的理由：runStream 以前是 fire-and-forget，外面拿不到"这一轮完了"的信号。
   * QQ 侧必须等到整轮结束再发消息，所以这里存住 promise 供 sendAwait await。
   * 清理在 runStream 的 finally 里 —— 必须在 done/fail 之后（顺序敏感，P2 的 D-04 同源）。
   */
  private readonly turns = new Map<string, Promise<ChatTurnOutcome>>()

  listSessions(): Session[] {
    this.ensureLoaded()
    return this.sessions.map(cloneSession)
  }

  /**
   * 桌面会话（侧栏可见的那些）。
   *
   * P6：渠道会话（id 形如 `qq:<uin>:<type>:<id>`）不进侧栏 —— 它们由 QQ 消息驱动出现，
   * 用户没有「新建 / 删除」动作，出现在侧栏只会制造困惑。主进程内仍然能拿到（listSessions）。
   */
  listDesktopSessions(): Session[] {
    // P4：故事会话同样不进「最近」列表 —— 它们由故事卡片进入（M12 / T10）。
    // 🔴 过滤必须在**主进程**这一层做（B3：完整性单位在入口层），渲染层再过滤会让 P7 双份显示。
    return this.listSessions().filter((item) => !isChannelSessionId(item.id) && !item.storyId)
  }

  createSession(input?: CreateSessionInput): Session {
    this.ensureLoaded()
    const now = Date.now()
    const settings = settingsStore.get()
    const wantedId = input?.id?.trim() ?? ''
    // P4：故事会话。storyId 形状非法一律抛（与路径穿越防线同一套形状）；合法则钉进会话。
    const storyIdOf =
      typeof input?.storyId === 'string' && input.storyId.trim() ? input.storyId.trim() : ''
    if (storyIdOf && !isStoryId(storyIdOf)) throw new Error('非法的故事区 id：' + storyIdOf)
    // P6：id 只允许 ensureChannelSession 传。撞上已有会话就报错，绝不静默覆盖别人的消息。
    if (wantedId && this.sessions.some((item) => item.id === wantedId)) {
      throw new Error('会话已存在：' + wantedId)
    }
    const session: Session = {
      id: wantedId || randomUUID(),
      title: input?.title?.trim() || DEFAULT_SESSION_TITLE,
      createdAt: now,
      updatedAt: now,
      messages: [],
      // 🔴 有 storyId 却不传 mode 时**必须**是 'story'：否则故事会话会静默变成 chat ——
      //    拿 chat 的提示词、进「最近」列表、还能被 chat 增强放行工具，而没有任何东西会报错。
      mode: normalizeMode(input?.mode ?? (storyIdOf ? 'story' : undefined)),
      characterId: input?.characterId?.trim() || settings.defaultCharacterId,
      // 新建会话时把当前活动工作区钉下来：之后用户在侧栏切换活动工作区，
      // 这个会话的目录边界不会跟着漂移（那会造成"同一个会话文件突然跑到别处"）。
      workspaceId: resolveWorkspace(settings, input?.workspaceId)?.id ?? null,
      modelProfileId: input?.modelProfileId?.trim() || null,
      modelId: input?.modelId?.trim() || null
    }
    if (storyIdOf) session.storyId = storyIdOf
    this.sessions.unshift(session)
    this.persist()
    return cloneSession(session)
  }

  /**
   * 删故事区时清掉它的全部会话（分支）。返回删除条数（P4 §4.10）。
   * 🔴 过滤用**全等**（item.storyId === storyId），不是前缀匹配 ——
   *    前缀匹配会让 story_a 的删除顺手带走 story_ab（A-16 盯着它）。
   */
  deleteSessionsByStory(storyId: string): number {
    this.ensureLoaded()
    const doomed = this.sessions.filter((item) => item.storyId === storyId)
    for (const session of doomed) {
      this.stop(session.id)
      // 故事区整个删掉时，它下面每条分支会话的摘要都是孤儿
      summaryService.forget(session.id)
    }
    this.sessions = this.sessions.filter((item) => item.storyId !== storyId)
    if (doomed.length > 0) this.persist()
    return doomed.length
  }

  /** 删除用户对应的私聊渠道会话，保留群聊与桌面会话。 */
  deleteSessionsOfUser(userId: string): number {
    this.ensureLoaded()
    const belongsToUser = (id: string): boolean => {
      const parsed = parseChannelKey(id)
      return Boolean(parsed && parsed.chatType === 'private' && parsed.chatId === userId)
    }
    const doomed = this.sessions.filter((session) => belongsToUser(session.id))
    if (doomed.length === 0) return 0
    for (const session of doomed) this.stop(session.id)
    this.sessions = this.sessions.filter((session) => !belongsToUser(session.id))
    this.persist()
    for (const session of doomed) summaryService.forget(session.id)
    return doomed.length
  }

  /**
   * 写入「AI 开场」——建故事区时由主进程调用（P4 / D12 / M14）。
   * 🔴 只允许在会话**还没有任何消息**时调用：否则中途插一条 assistant，
   *    会造成两条连续 assistant（模型下一轮会以为自己说了两遍）。
   * 🔴 它不是「用户说了话的回复」，所以**不触发**记忆抽取、不写 user 消息。
   */
  appendOpeningMessage(sessionId: string, text: string): Message {
    this.ensureLoaded()
    const content = typeof text === 'string' ? text.trim() : ''
    if (!content) throw new Error('开场文案不能为空')
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    if (session.messages.length > 0) throw new Error('会话已有消息，不能再写开场')
    const message: Message = {
      id: randomUUID(),
      role: 'assistant',
      content,
      createdAt: Date.now(),
      status: 'done',
      toolCalls: []
    }
    session.messages.push(message)
    session.updatedAt = Date.now()
    this.persist()
    return cloneMessage(message)
  }

  /**
   * 故事区旁白：追加一条 narration 消息并落盘，**不调用模型**。
   *
   * 🔴 为什么是独立入口而不是 send({ role:'narration' })：
   *    send() 一定会建 assistant 占位并启动流式轮次；旁白的语义恰恰是“不触发回答”。
   *    混进 send 后，想跳过生成就得加分支，最终两条路径的落盘顺序会分叉。
   * 🔴 只能用于 story：普通 chat 没有“下次对话再下发”的故事上下文，也没有居中旁白的展示位。
   * 🔴 生成中拒绝：否则旁白会落在本轮 user/assistant 之间，下一轮上下文顺序不再是一条时间线。
   */
  narrate(sessionId: string, content: string): Message {
    this.ensureLoaded()
    const text = typeof content === 'string' ? content.trim() : ''
    if (!text) throw new Error('旁白内容不能为空')
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    if (session.mode !== 'story' || !session.storyId) throw new Error('旁白只能用于故事区对话')
    if (this.inflight.has(session.id)) throw new Error('当前会话仍在生成中，稍后再写旁白')

    const message: Message = {
      id: randomUUID(),
      role: 'narration',
      content: text,
      createdAt: Date.now(),
      status: 'done'
    }
    session.messages.push(message)
    session.updatedAt = Date.now()
    this.persist()
    return cloneMessage(message)
  }

  /**
   * 批量追加**已构造好**的消息（P6 派生分支时把源分支的前缀抄进新会话）。
   *
   * 🔴 与 appendOpeningMessage 的区别：那个只允许空会话 + 固定 assistant；这里允许任意条、
   *    任意 role，因为它是「复制一段既成事实」，不是「新写一句开场」。
   * 🔴 id 由调用方（derive）重新生成并写入，本方法只负责落进 session 并持久化。
   */
  appendMessages(sessionId: string, messages: Message[]): Message[] {
    this.ensureLoaded()
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    if (!Array.isArray(messages) || messages.length === 0) return []
    for (const message of messages) session.messages.push(message)
    session.updatedAt = Date.now()
    this.persist()
    return messages.map(cloneMessage)
  }

  countTransferImports(fingerprint: string): number {
    // 冷启动的 ensureLoaded 会修复中断消息并落盘；导入预览只读。
    let sessions: Session[] = this.sessions
    if (!this.loaded) {
      try {
        const stored = JSON.parse(readFileSync(this.file, 'utf8'))
        if (Array.isArray(stored)) sessions = stored
      } catch { /* 缺失或读坏旧文件不影响预览 */ }
    }
    const imports = new Set<string>()
    for (const session of sessions) {
      const source = session?.importedFrom
      if (source?.fingerprint === fingerprint && typeof source.importId === 'string') imports.add(source.importId)
    }
    return imports.size
  }

  /** 导入专用：只在同步事务中初始化本次新建的空会话。 */
  initializeImportedSession(sessionId: string, messages: Message[], source: ImportedFrom): Session {
    if (!this.importSnapshot || this.importSnapshot.some((item) => item.id === sessionId)) {
      throw new Error('只能初始化本次导入新建的会话')
    }
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session || session.messages.length || session.importedFrom) {
      throw new Error('导入目标不是空会话')
    }
    session.messages = messages.map(cloneMessage)
    session.importedFrom = { ...source }
    return cloneSession(session)
  }

  /** createSession（包括 createStory 内部调用）延后至整批完成时一次落盘。 */
  commitImportedSessions<T>(create: () => T, afterPersist?: (created: T) => void): T {
    if (this.importSnapshot) throw new Error('正在导入对话')
    this.ensureLoaded()
    if (this.historyReadFailed) throw new Error('已有会话存档读取失败，请先修复存档')
    const prior = this.sessions.slice()
    this.importSnapshot = prior
    let written = false
    try {
      const created = create()
      this.writeSessions(true)
      written = true
      afterPersist?.(created)
      return created
    } catch (error) {
      this.sessions = prior
      if (written) {
        try {
          this.writeSessions(true)
        } catch (rollbackError) {
          console.error('[chat] 导入会话回滚失败', rollbackError)
          throw new Error('导入失败，会话回滚落盘失败，请检查存储目录')
        }
      }
      throw error
    } finally {
      this.importSnapshot = null
    }
  }

  /** 某个故事区下的全部会话（P6 的分支树会用到；本 Phase 只给 P6 / P7 留口） */
  listSessionsByStory(storyId: string): Session[] {
    this.ensureLoaded()
    return this.sessions.filter((item) => item.storyId === storyId).map(cloneSession)
  }

  /**
   * 渠道会话的幂等创建（P6 G3）。
   *
   * 语义：这个外部键「有没有对应会话」不再由绑定表回答，而是由 sessions.json 本身回答。
   *  - 已有 → 直接返回（顺手把 title 补成 label：用户后来填了群名，侧栏/导出才对得上）
   *  - 没有 → 用外部键当 id 建一条
   *
   * ⚠️ 这里**允许**补 title，而 updateSession 不允许 —— 因为 updateSession 是渲染层入口，
   *    放开它等于让用户改会话标题。本方法是主进程内部专用，title 只来自白名单 label。
   *
   * ⚠️ 渠道会话不绑工作区（K1 实测：resolveWorkspace('') 会回落到**活动**工作区，
   *    所以不能靠传空串，必须建完立刻把 workspaceId 清成 null 再落盘）。
   */
  ensureChannelSession(sessionId: string, opts?: {
    title?: string; mode?: ConversationMode
    modelProfileId?: string | null; modelId?: string | null
  }): Session {
    this.ensureLoaded()
    const id = sessionId.trim()
    if (!id) throw new Error('渠道会话 id 不能为空')
    const wanted = opts?.title?.trim()
    const existing = this.sessions.find((item) => item.id === id)
    if (existing) {
      let changed = false
      if (wanted && existing.title !== wanted) {
        existing.title = wanted
        changed = true
      }
      // 省略字段保持原值；显式 null 用于切回默认。
      for (const key of ['modelProfileId', 'modelId'] as const) {
        if (opts?.[key] === undefined) continue
        const value = opts[key]?.trim() || null
        if (existing[key] !== value) {
          existing[key] = value
          changed = true
        }
      }
      if (changed) {
        existing.updatedAt = Date.now()
        this.persist()
      }
      return cloneSession(existing)
    }
    const created = this.createSession({
      id,
      title: wanted || id,
      modelProfileId: opts?.modelProfileId,
      modelId: opts?.modelId,
      ...(opts?.mode ? { mode: opts.mode } : {})
    })
    const stored = this.sessions.find((item) => item.id === created.id)
    if (stored && stored.workspaceId !== null) {
      stored.workspaceId = null
      this.persist()
    }
    return cloneSession(stored ?? created)
  }

  /**
   * 改会话的模式 / 角色。
   *
   * 🔴 两者的门槛**不一样**，别被「都不能改」的旧印象带偏：
   *    - 模式决定这一轮给不给工具，中途换会把已经发生的工具调用变成无主操作，所以只允许空会话改；
   *    - 角色只是下一轮换一份人格提示词，历史消息一个字都不动，所以**随时可改**
   *      （对话页的角色切换器就靠这条：换角色不用新建对话）；
   *    - 两者共同的硬门槛是「没有进行中的生成」，下一句就查 inflight。
   */
  updateSession(id: string, patch: UpdateSessionInput): Session {
    this.ensureLoaded()
    const session = this.sessions.find((item) => item.id === id)
    if (!session) throw new Error('会话不存在')
    if (this.inflight.has(id)) throw new Error('当前会话正在生成，先停止再改')

    if (patch.preSend !== undefined) {
      if (isChannelSessionId(id)) throw new Error('渠道会话不支持预发送')
      if (this.turns.has(id)) throw new Error('当前会话仍在生成中')
      if (typeof patch.preSend !== 'boolean') throw new Error('预发送状态必须为布尔值')
      session.preSend = patch.preSend
    }
    if (patch.mode !== undefined) {
      if (session.messages.length > 0) throw new Error('已有消息的会话不能切换模式，请新建对话')
      session.mode = normalizeMode(patch.mode)
    }
    if (patch.characterId !== undefined) {
      const next = String(patch.characterId).trim()
      if (!next) throw new Error('角色不能为空')
      // 🔴 必须校验「提示词库里真有这个目录」。缺了这道校验，拼错或角色被删也会写进会话，
      //    而 compose() 对缺目录是 fail-safe（跳过角色那几段继续拼），界面照常回消息 ——
      //    用户看到的现象是「她忽然没了人格」，不是一个错误。这种静默降级最难查。
      if (!promptStore.hasCharacter(next)) throw new Error('角色不存在：' + next)
      session.characterId = next
    }
    // 换工作区不需要锁会话：和换模型同理，下一步请求就用新值。
    // 传 null = 回到「跟随当前活动工作区」。
    if (patch.workspaceId !== undefined) {
      const settings = settingsStore.get()
      const next = resolveWorkspace(settings, patch.workspaceId)
      if (!next) throw new Error('没有可用的工作区')
      session.workspaceId = next.id
    }
    // 换模型不需要锁会话：下一步请求就会用新值，正在跑的这一步保持启动时的选择
    if (patch.modelProfileId !== undefined) {
      session.modelProfileId = patch.modelProfileId ? String(patch.modelProfileId).trim() : null
    }
    if (patch.modelId !== undefined) {
      session.modelId = patch.modelId ? String(patch.modelId).trim() : null
    }
    session.updatedAt = Date.now()
    this.persist()
    return cloneSession(session)
  }

  /**
   * 工作区被移出列表时，把绑在它上面的会话改绑到别的工作区。
   *
   * 不这么做的话，那些会话会带着一个失效的 workspaceId 留在盘里：
   * 侧栏按工作区过滤，「最近」里再也看不到它们——用户看到的是"对话凭空消失"。
   * 宁可让它们回到默认工作区（用户能重新看见、重新选目录），也不能静默失联。
   */
  reassignWorkspace(fromWorkspaceId: string, toWorkspaceId: string | null): number {
    this.ensureLoaded()
    let moved = 0
    for (const session of this.sessions) {
      if (session.workspaceId !== fromWorkspaceId) continue
      session.workspaceId = toWorkspaceId
      session.updatedAt = Date.now()
      moved += 1
    }
    if (moved > 0) this.persist()
    return moved
  }

  deleteSession(id: string): void {
    this.ensureLoaded()
    this.stop(id)
    this.sessions = this.sessions.filter((s) => s.id !== id)
    this.persist()
    // 会话没了，它的摘要就是孤儿：不清掉会让 summaries.json 只增不减，
    // 而且同 id 重建会话时会拿回一段不属于它的记忆。
    summaryService.forget(id)
  }

  stop(sessionId: string): void {
    const controller = this.inflight.get(sessionId)
    if (!controller) return
    controller.abort()
    this.inflight.delete(sessionId)
    permissionGate.cancelSession(sessionId)
  }
  /**
   * P7：中止**所有**在飞的生成。
   *
   * 🔴 为什么必须单独有这一步：stop(id) 只停一条；清空前要把每一条都停掉，
   *    否则在飞的 runStream 会在 finally 里 persist() —— 把刚删掉的会话写回来。
   */
  abortAll(): void {
    for (const sessionId of [...this.inflight.keys()]) this.stop(sessionId)
  }

  /**
   * P7（M13 + M14）：清空全部会话，并把 sessions.json 写回 []。返回清掉的条数。
   *
   * 🔴 写回的是 [] 而不是删掉文件：M14 明确要求「写回空白 sessions.json（内容 []）」。
   * 🔴 停飞任务由调用方先做完（wipeAllData 里先 abortAll），这里只负责清 + persist。
   */
  wipeAllSessions(): number {
    this.ensureLoaded()
    for (const sessionId of [...this.inflight.keys()]) this.stop(sessionId)
    const count = this.sessions.length
    this.sessions = []
    this.persist()
    return count
  }

  /**
   * 重试刚才那一轮（用户 2026-11-14 反馈的核心诉求）。
   *
   * 语义是「重跑这一轮」，不是「再发一次话」：
   *  - 复用失败那条 assistant 的 **id**，清空正文 / 思考 / 工具记录后重跑，
   *    **不新增用户消息**。新增的话历史里会有两句一模一样的原话，侧栏条数也会虚增；
   *  - 只允许重试**最后一条**回复：中间那条重跑会把后面既成事实的上下文截断，
   *    模型看到的时间线会前后打架（摘要锚点也会跟着漂）；
   *  - 失败原因不进正文：正文永远是模型说的话，错误是我们的。
   */
  /** 手动摘要只复用现有模型/租户解析，不生成聊天消息、不删除摘要。 */
  retrySummary(sessionId: string) {
    this.ensureLoaded()
    const session = this.sessions.find(item => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    const settings = this.effectiveSettings(session, settingsStore.get())
    const provider = this.summaryProvider(settings, createProvider(settings))
    const channel = parseChannelKey(session.id)
    const personas = channel?.chatType === 'group'
      ? summaryService.personasOf(session.id)
      : [this.activePersonaOf(channel ? channel.chatId : ROOT_USER_ID)]
    if (personas.length === 0) {
      throw new Error('该群聊会话还没有摘要记录，请等群里下一条消息触发')
    }
    for (const personaId of personas) {
      summaryService.schedule(session, personaId, provider, settings, true)
    }
    return summaryService.status()
  }

  async retry(sessionId: string, messageId: string, sender: WindowLike): Promise<Message> {
    return this.restartTurn(sessionId, messageId, windowSink(sender))
  }

  /** 重试的同步内核（IPC 与测试共用同一份，不写第二套）。 */
  private restartTurn(sessionId: string, messageId: string, sink: ChatSink): Message {
    this.ensureLoaded()
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    // 与 updateSession 同一条硬门槛：有生成在跑就别动手，否则两轮会往同一条消息里写
    if (this.inflight.has(session.id)) throw new Error('当前会话仍在生成中，先停止再重试')
    const index = session.messages.findIndex((item) => item.id === messageId)
    if (index === -1) throw new Error('这条消息不存在（可能已经被删掉了）')
    const message = session.messages[index]
    if (message.role !== 'assistant') throw new Error('只有回复能重试')
    if (index !== session.messages.length - 1) throw new Error('只能重试最后一条回复')
    // 故事开场仍不可重试；预发送的纯旁白轮有真实输入，允许复用原助手占位。
    const hasUser = session.messages.some((item) => item.role === 'user')
    if (!hasUser) {
      let previousAssistant = index - 1
      while (previousAssistant >= 0 && session.messages[previousAssistant].role !== 'assistant') previousAssistant -= 1
      const hasNarration = session.mode === 'story' && Boolean(session.storyId) && !isChannelSessionId(session.id)
        && session.messages.slice(previousAssistant + 1, index).some((item) => item.role === 'narration' && item.content.trim())
      if (!hasNarration) throw new Error('这段对话还没有用户发言，没有可重试的一轮')
      if (this.turns.has(session.id)) throw new Error('当前会话仍在生成中，先停止再重试')
    }

    message.content = ''
    message.toolCalls = []
    delete message.reasoning
    delete message.error
    // P6：上一轮的告警属于上一轮。重试成功后还挂着「auto_continue 已临时关闭」是噪音，
    // 而且它会和 done 里的新 warnings 混在一起（旧值覆盖新值时没人看得出哪条是这次的）。
    delete message.warnings
    message.status = 'streaming'
    session.updatedAt = Date.now()
    this.persist()

    const controller = new AbortController()
    this.inflight.set(session.id, controller)
    // 与 begin() 同一姿势：先起轮次，再登记 turns（runStream 的 finally 会清掉两条）
    const turn = this.runStream(session, message, sink, controller)
    this.turns.set(session.id, turn)
    return cloneMessage(message)
  }

  /** 两个编辑出口共用校验；所有校验先于内存/磁盘修改。 */
  private editableMessage(sessionId: string, messageId: string, content: string) {
    this.ensureLoaded()
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    if (this.inflight.has(session.id)) throw new Error('当前会话仍在生成中，先停止再重试')
    if (isChannelSessionId(session.id)) throw new Error('渠道会话的消息只读')
    const index = session.messages.findIndex((item) => item.id === messageId)
    if (index === -1) throw new Error('这条消息不存在（可能已经被删掉了）')
    const message = session.messages[index]
    if (message.role !== 'user' && message.role !== 'narration') {
      throw new Error('只能编辑用户消息或旁白，助手回复请使用重试')
    }
    if (typeof content !== 'string' || !content.trim()) throw new Error('消息内容为空')
    return { session, message, index }
  }

  updateMessage(sessionId: string, messageId: string, content: string): Message {
    const { session, message } = this.editableMessage(sessionId, messageId, content)
    message.content = content
    storyArchiveService.invalidate(session)
    session.updatedAt = Math.max(Date.now(), session.updatedAt + 1)
    this.persist()
    return cloneMessage(message)
  }

  /** 与 restartTurn 同构；保存和截断原子完成，摘要/记忆继续由既有锚点自愈。 */
  resendFrom(sessionId: string, messageId: string, content: string, sender: WindowLike): Message {
    const { session, message, index } = this.editableMessage(sessionId, messageId, content)
    message.content = content
    delete message.error
    delete message.warnings
    session.messages.length = index + 1
    storyArchiveService.invalidate(session)
    const now = Date.now()
    const placeholder: Message = {
      id: randomUUID(), role: 'assistant', content: '', createdAt: now,
      status: 'streaming', toolCalls: []
    }
    session.messages.push(placeholder)
    session.updatedAt = Math.max(now, session.updatedAt + 1)
    this.persist()
    const controller = new AbortController()
    this.inflight.set(session.id, controller)
    const turn = this.runStream(session, placeholder, windowSink(sender), controller)
    this.turns.set(session.id, turn)
    return cloneMessage(placeholder)
  }

  /**
   * 删掉一条消息（用户 2026-11-14：失败的气泡要能清掉，不能只能留着看）。
   *
   * 只做「从数组里拿掉 + 落盘」：摘要游标由 historyOf 自愈。
   * 锚点仍在则按 id 重挂；锚点丢失则重挂到末尾窗口起点，保留四段记忆。
   */
  deleteMessage(sessionId: string, messageId: string): void {
    this.ensureLoaded()
    const session = this.sessions.find((item) => item.id === sessionId)
    if (!session) throw new Error('会话不存在')
    if (this.inflight.has(session.id)) throw new Error('当前会话正在生成，先停止再删')
    const index = session.messages.findIndex((item) => item.id === messageId)
    if (index === -1) throw new Error('这条消息不存在（可能已经被删掉了）')
    session.messages.splice(index, 1)
    storyArchiveService.invalidate(session)
    session.updatedAt = Date.now()
    this.persist()
  }

  /**
   * 渲染进程入口：行为与改动前完全一致（同步返回一条 SendResult，生成在后台继续）。
   *
   * 参数是 WindowLike（收口在 sink 里），调用方 ipc/index.ts:115 传的仍然是 event.sender，
   * 一个字都不用改 —— 渲染层的 IPC 契约与载荷结构保持原样。
   */
  async send(input: SendInput, sender: WindowLike): Promise<SendResult> {
    return (await this.begin(input, windowSink(sender))).result
  }

  /**
   * 无窗口调用方用这个：能 await 完整一轮，拿到结构化结果。
   *
   * 与 send() 共用 begin()，区别只有一处 —— send() 丢掉那个 promise，sendAwait() 等它。
   * 没有第二份实现，所以新增这条路径不会改变渲染层的任何行为。
   */
  async sendAwait(input: SendInput, sink: ChatSink): Promise<ChatTurnOutcome> {
    return (await this.begin(input, sink)).turn
  }

  /** 该会话是否有正在跑的一轮（P4 用来判断「正在生成」，不必自己维护状态） */
  isGenerating(sessionId: string): boolean {
    return this.turns.has(sessionId)
  }

  /** 只追加用户消息。旁白继续复用 narrate，不创建助手占位或调用 provider。 */
  queueMessage(input: SendInput): Message {
    this.ensureLoaded()
    if (isChannelSessionId(input.sessionId)) throw new Error('渠道会话不支持预发送')
    const session = this.sessions.find((item) => item.id === input.sessionId)
    if (!session) throw new Error('会话不存在')
    if (this.inflight.has(session.id) || this.turns.has(session.id)) throw new Error('当前会话仍在生成中')
    const content = typeof input.content === 'string' ? input.content.trim() : ''
    if (!content) throw new Error('消息内容为空')
    const message: Message = { id: randomUUID(), role: 'user', content, createdAt: Date.now(), status: 'done' }
    session.messages.push(message)
    session.updatedAt = message.createdAt
    if (session.title === DEFAULT_SESSION_TITLE) session.title = deriveTitle(content)
    this.persist()
    return cloneMessage(message)
  }

  /** 待回复队列是最后一条助手消息之后的普通 user / narration，无额外消息状态。 */
  async requestReply(input: RequestReplyInput, sender: WindowLike): Promise<Message> {
    if (isChannelSessionId(input.sessionId)) throw new Error('渠道会话不支持预发送')
    return (await this.begin({ sessionId: input.sessionId, content: '' }, windowSink(sender), true)).result
  }

  /** send / sendAwait 的共用实现：校验、造消息、起一轮，返回「立即结果」与「整轮 promise」。 */
  private async begin(
    input: SendInput, sink: ChatSink, skipUserAppend?: false
  ): Promise<{ result: SendResult; turn: Promise<ChatTurnOutcome> }>
  private async begin(
    input: SendInput, sink: ChatSink, skipUserAppend: true
  ): Promise<{ result: Message; turn: Promise<ChatTurnOutcome> }>
  private async begin(
    input: SendInput,
    sink: ChatSink,
    skipUserAppend = false
  ): Promise<{ result: SendResult | Message; turn: Promise<ChatTurnOutcome> }> {
    this.ensureLoaded()
    const content = input.content.trim()
    if (!skipUserAppend && !content) throw new Error('消息内容为空')

    const session = this.sessions.find((s) => s.id === input.sessionId)
    if (!session) throw new Error('会话不存在')
    if (this.inflight.has(session.id)) throw new Error('当前会话仍在生成中')

    if (skipUserAppend) {
      if (isChannelSessionId(session.id)) throw new Error('渠道会话不支持预发送')
      if (this.turns.has(session.id)) throw new Error('当前会话仍在生成中')
      const lastAssistant = session.messages.findLastIndex((item) => item.role === 'assistant')
      const pending = session.messages.slice(lastAssistant + 1)
      if (!pending.some((item) => (item.role === 'user' || item.role === 'narration') && item.content.trim())) {
        throw new Error('还没有待回复的内容')
      }
    }

    const now = Date.now()
    const userMessage: Message = {
      id: randomUUID(),
      role: 'user',
      content,
      createdAt: now,
      status: 'done'
    }
    const assistantMessage: Message = {
      id: randomUUID(),
      role: 'assistant',
      content: '',
      createdAt: now,
      status: 'streaming',
      toolCalls: []
    }

    if (skipUserAppend) session.messages.push(assistantMessage)
    else session.messages.push(userMessage, assistantMessage)
    session.updatedAt = now
    if (!skipUserAppend && session.title === DEFAULT_SESSION_TITLE) session.title = deriveTitle(content)
    this.persist()

    const controller = new AbortController()
    this.inflight.set(session.id, controller)
    // runStream 自己把异常收敛成 status:'error' 的 outcome，所以这里不会有未处理的 rejection
    const turn = this.runStream(session, assistantMessage, sink, controller)
    this.turns.set(session.id, turn)

    return {
      result: skipUserAppend
        ? cloneMessage(assistantMessage)
        : { userMessage: { ...userMessage }, assistantMessage: cloneMessage(assistantMessage) },
      turn
    }
  }

  private async runStream(
    session: Session,
    message: Message,
    sink: ChatSink,
    controller: AbortController
  ): Promise<ChatTurnOutcome> {
    const startedAt = Date.now()
    // 本轮用户原话，既是记忆检索的 query，也是抽取记忆的输入
    const userText = this.latestUserText(session)
    const stored = settingsStore.get()
    // 档案是唯一真源：这里再算一次，避免镜像字段与档案不同步时用错模型。
    // 会话自己指定的档案/模型优先，没指定才用默认档案。
    const settings = this.effectiveSettings(session, stored)
    const provider = createProvider(settings)
    // 供给由 capability.ts 统一判定（P1）。不再用 mode === 'agent' 一刀切：
    // chat 会话在开启工具增强后也要拿得到工具目录（P9 的授权闸门因此才可能被触发）。
    // 🔴 这里只算「给不给」，不判「能不能执行」——授权在 runTool 的 channelToolVerdict
    //    与 permissionGate 两层（M24：供给与授权正交）。
    const definitions = resolveToolSupply({
      mode: session.mode,
      allTools: listDefinitions(),
      chatTools: stored.chatTools,
      isChannel: isChannelSessionId(session.id),
      channelChatType: parseChannelKey(session.id)?.chatType
    })

    // 记忆检索只在这一轮开始时做一次。
    // 绝不能放进 buildPayload：那个函数在工具循环里每轮都会调用，
    // 把 embedding 重算 N 次既慢又浪费。
    // 任何失败都必须降级成空串——记忆坏了不能影响聊天。
    // P5 G5：按域召回。空数组 = 不召回（fail-closed），此时连 embedding 都不算。
    // 任何失败都必须降级成空串——记忆坏了不能影响聊天。
    // P4：记忆路由在**这里**算一次（唯一判定点 memoryRouteOf），召回与抽取共用同一个 route。
    // 🔴 故事区走**它自己的库**，所以不能只传域 —— 库换错时域对不对已经不重要了。
    // P2：租户也在这里算一次，与 route 一起下发给召回和后台抽取（b2：不许两处各判一次）。
    //     route.scope 只回答「这条会话有没有可写域」，不再拼接进 PersonaIdentity。
    const memoryRoute = memoryRouteOf(session)
    const memoryTenant = this.memoryTenantOf(session, sink)
    const memoryTenants: PersonaIdentity[] = memoryRoute.scope ? [memoryTenant] : []
    // P6 / T12：故事区按分支可见性过滤召回（分叉点之后的记忆不泄漏到之前的分支）。
    // 非故事区不传 visible —— P5 行为逐字不变（A-20b）。
    const visible = memoryRoute.storyId
      ? branchVisibility(memoryRoute.storyId, session.id).visible
      : undefined
    const memoryBlock =
      !userText.trim() || memoryTenants.length === 0
        ? ''
        : await this
            .recallMemory(userText, stored.memory, memoryRoute, memoryTenants, visible)
            .catch(() => '')

    // 故事设定（世界书目录 + 档位 + 画像）只在这一轮开始时取一次（C22：显式透传，
    // 不挂 session）。理由同记忆：buildPayload 在工具循环里每轮都调用，每轮读盘 + parse 是浪费。
    const storyPrompt = this.storyPromptOf(session)

    // 时间只在「这一轮开始时」采样一次。
    // 放进循环里每步重取有两个坏处：工具循环一步一调会把时间戳刷成不同值，
    // 模型刚说完「凌晨 0:27」下一步又看到「0:28」，会开始纠结自己算错了。
    // 需要更新鲜的时间时，模型调 clock.now 即可。
    const clockBlock = clockNotice()

    // ── 供给闸（ERR-01）：本轮「允许被调用」的工具名集合 ────────────────
    // 必须建在循环外：definitions 在整轮内是不变量（runStream 开头算完就不再变），
    // 放进循环里重算会诱导后来者「顺手」重算 definitions，破坏「一轮内供给不变」的语义。
    const allowedTools = new Set(definitions.map((tool) => tool.name))

    // 被供给闸拦下的调用：**仍要**落进 message.toolCalls 并回喂理由，
    // 但绝不能再进 runTool —— 否则白拦一次，工具照跑。
    const blockedCalls = new Set<ToolCallRecord>()

    let outcome: ChatTurnOutcome
    try {
      for (let turn = 0; turn < MAX_TOOL_TURNS; turn += 1) {
        if (controller.signal.aborted) break

        const useBridge = bridgeEligible(session, stored)
        const history = summaryService.historyOf(session, memoryTenant.personaId)
        const budgetParts: { storyBlock?: string; storyBudgetTokens?: number; retainedStoryBlock?: string } = {}
        const payload = await this.buildPayload(
          session,
          memoryBlock,
          clockBlock,
          definitions.length > 0,
          storyPrompt,
          memoryTenant.personaId,
          useBridge,
          history,
          useBridge ? budgetParts : undefined
        )
        const prepareBudget: BridgePrepareBudget = async (source) => {
          if (source.budgetTotal === null) {
            throw new BridgeFailure('fail:budget', source.warning ?? '未读到 ST 上下文设置，请配置手填预算')
          }
          let currentPayload = payload
          let currentMemory = memoryBlock
          let currentStory = budgetParts.storyBlock ?? ''
          const personaTokens = estimateBridgeTokens(storyPrompt?.background?.trim() ? '【本故事背景与剧本设定】\n' + storyPrompt.background.trim() : '')
            + estimateBridgeTokens(storyPrompt?.profile?.trim() ?? '')
          const fixedTokens = (source.fixedPromptTokens ?? 0) + estimateBridgeTokens(clockBlock)
            + estimateBridgeTokens(summaryService.systemBlock(session, memoryTenant.personaId))
          for (let attempt = 0; attempt < 4; attempt += 1) {
            const allocation = allocateBridgeBudget({
              budgetTotal: source.budgetTotal, stReserveTokens: source.stReserveTokens,
              personaTokens, fixedTokens, storyTokens: estimateBridgeTokens(currentStory),
              memoryTokens: estimateBridgeTokens(currentMemory), messages: toBridgeMessages(currentPayload)
            })
            if (!allocation.ok) throw new BridgeFailure('fail:budget', allocation.message!, '', allocation)
            const shrinkStory = allocation.storyTokens < estimateBridgeTokens(currentStory)
            const shrinkMemory = allocation.memoryTokens < estimateBridgeTokens(currentMemory)
            if (!shrinkStory && !shrinkMemory) return {
              messages: allocation.messages, systemPrompts: toBridgeSystemPrompts(currentPayload),
              historyDropped: allocation.historyDropped, budgetUsed: allocation.budgetUsed,
              budgetTotal: allocation.budgetTotal, stReserveTokens: allocation.stReserveTokens
            }
            if (shrinkMemory) {
              currentMemory = allocation.memoryTokens === 0 || attempt > 0 ? '' : await this.recallMemory(
                userText, { ...stored.memory, budgetTokens: Math.floor(allocation.memoryTokens / 1.1) },
                memoryRoute, memoryTenants, visible
              ).catch(() => '')
            }
            const nextParts = {
              storyBudgetTokens: shrinkStory ? (attempt > 0 ? 0 : Math.floor(allocation.storyTokens / 1.1))
                : Math.floor(estimateBridgeTokens(currentStory) / 1.1),
              storyBlock: '',
              retainedStoryBlock: shrinkStory ? undefined : currentStory
            }
            currentPayload = await this.buildPayload(session, currentMemory, clockBlock, false, storyPrompt,
              memoryTenant.personaId, true, history, nextParts)
            currentStory = nextParts.storyBlock
          }
          throw new BridgeFailure('fail:budget', '上下文预算降级后仍超额，本轮未发送')
        }
        const calls: ToolCallRecord[] = []

        // ── P6：生成源二选一（**唯一**一处）。判定本身不在这里拼条件：
        //    bridgeEligible 是 J-06 的单点，停止条件 2 盯着「别处再出现 mode === 'story' + 开关」。
        //    🔴 桥接分支与 provider.stream 同形状（都是 AsyncGenerator<{type:'text'}>），
        //    所以下面的循环、落库、收尾、abort 一行都不需要分叉 —— 关掉开关即逐字回到旧路径。
        let bridgeFinal: string | null = null
        const streamSource = useBridge
          ? bridgeStream({
              sessionId: session.id,
              messages: toBridgeMessages(payload),
              historyBefore: history.length,
              prepareBudget,
              systemPrompts: toBridgeSystemPrompts(payload),
              signal: controller.signal,
              // F-06：告警先进这一轮的 message，再由 done 广播带出去（不拼进 content，M5）
              onWarnings: (list) => {
                message.warnings = list.slice()
              },
              // F-04 / M5：落库必须是桥接结论的正文，不是流式拼出来的那份（丢片不能改历史）
              onFinal: (text) => {
                bridgeFinal = text
              }
            })
          : provider.stream({
              messages: payload,
              settings,
              signal: controller.signal,
              tools: definitions
            })

        for await (const event of streamSource) {
          if (controller.signal.aborted) break
          if (event.type === 'text') {
            message.content += event.text
            const delta: ChatDelta = { sessionId: session.id, messageId: message.id, delta: event.text }
            sink.delta(delta)
          } else if (event.type === 'reasoning') {
            // 思考增量：只累积到 message.reasoning + 广播给桌面，**不进 content**。
            // 进 content 会被当成回答的一部分落库、回灌下一轮、甚至被 QQ 发到群里。
            message.reasoning = (message.reasoning ?? '') + event.text
            sink.reasoning({ sessionId: session.id, messageId: message.id, delta: event.text })
          } else if (event.type === 'tool_call') {
            // ── 供给闸（ERR-01）：本轮没交给模型的工具，一律不认。 ──
            //
            // 🔴 为什么必须在这里拦，而不是信任「请求里没带 tools」：
            //    openAiProvider 在 tools 为空时**不发 tools 字段**（openAiProvider.ts:27），
            //    请求本身是合法的、服务端不会报错；而 messages 里的历史 role:'tool'
            //    会让模型继续吐 tool_calls（真机实测：execute_command）。
            //    下面三道闸（未注册 / 按人授权 / 权限模式）都不回答「本轮给不给」。
            //
            // 🔴 被拦的调用仍要 calls.push：否则模型下一轮拿不到 role:'tool' 回执，
            //    会以为自己的调用被吞了，在同一轮里反复重试同一个工具（卡满 MAX_TOOL_TURNS）。
            if (!allowedTools.has(event.call.name)) {
              const blocked = toRecord(event.call)
              blocked.status = 'denied'
              // 措辞面向模型可转述：这条会作为 role:'tool' 消息回喂，不许出现内部术语。
              blocked.error =
                '本轮没有向模型提供这个工具（工具增强已关闭或未勾选），所以这次调用没有执行。' +
                '如果确实需要，请让用户在桌面端的设置里打开。'
              blockedCalls.add(blocked)
              calls.push(blocked)
              continue
            }
            calls.push(toRecord(event.call))
          }
        }

        // 桥接的最终正文覆盖流式拼接的那份（顺序敏感：必须在 for await 之后、aborted 判断之前）。
        // 🔴 只在真的拿到了正文时覆盖：桥接失败/取消时 bridgeFinal 是 null，此时留给 catch/abort 分支。
        if (bridgeFinal !== null) message.content = bridgeFinal

        if (controller.signal.aborted) break
        if (calls.length === 0) break

        message.toolCalls = [...(message.toolCalls ?? []), ...calls]
        this.emitTool(sink, session, message)

        for (const record of calls) {
          if (controller.signal.aborted) break
          // 供给闸已经拦下的调用：只留记录，不执行（ERR-01）。
          // 判的是对象身份而不是 status/name：同一轮里名字相同的两次调用要分别处理。
          if (blockedCalls.has(record)) continue
          await this.runTool(record, session, message, sink)
        }
        this.emitTool(sink, session, message)
        this.persist()
      }

      message.status = 'done'
      // 快照必须在 finally 之前取（A23：写入时机决定可引用对象）
      const done: ChatDone = {
        sessionId: session.id,
        messageId: message.id,
        content: message.content,
        toolCalls: cloneCalls(message.toolCalls),
        // 没思考时字段缺省为 undefined（不是空串）：渲染层据此决定「显不显示折叠块」
        ...(message.reasoning ? { reasoning: message.reasoning } : {}),
        // P6：告警同理 —— 空数组不出现，免得白画一行空的灰字
        ...(message.warnings && message.warnings.length > 0 ? { warnings: message.warnings } : {})
      }
      sink.done(done)
      outcome = {
        status: controller.signal.aborted ? 'aborted' : 'done',
        sessionId: session.id,
        messageId: message.id,
        content: done.content,
        toolCalls: done.toolCalls,
        durationMs: Date.now() - startedAt
      }
    } catch (error) {
      message.status = 'error'
      const text = error instanceof Error ? error.message : String(error)
      // 原因跟着这条消息落盘（用户 2026-11-14）：只发一次 fail 广播的话，
      // 关掉顶部错误条、或者重启应用之后就再也查不到「上一轮为什么没回」。
      message.error = text
      sink.fail({ sessionId: session.id, messageId: message.id, message: text })
      outcome = {
        status: 'error',
        sessionId: session.id,
        messageId: message.id,
        content: message.content,
        toolCalls: cloneCalls(message.toolCalls),
        error: text,
        durationMs: Date.now() - startedAt
      }
    } finally {
      this.inflight.delete(session.id)
      // turns 的清理必须在 done/fail 之后（顺序敏感：先记账会被 await 方读成"还在跑"）
      this.turns.delete(session.id)
      session.updatedAt = Date.now()
      this.persist()
      this.scheduleExtraction(session, userText, memoryRoute, memoryTenant)
      // P3：人设历史（D7）。同步写、不 await：SQLite 本地写是微秒级，失败已在 store 内部收敛成 warn。
      // 🔴 助手那一条只在**真正说完**时才写：aborted 的正文是半句话，写进历史会让下一轮
      //    把断章当既成事实（与摘要「半句话不压缩」同一条道理）。
      this.recordHistory(
        session,
        message,
        memoryTenant,
        message.status === 'done' && !controller.signal.aborted,
        memoryRoute.storyId
      )
      // 对话层记忆：够阈值就在后台压一次，**不 await**。
      // 放在 finally 里而不是 try 末尾：出错的那一轮也该把已发生的对话记进摘要，
      // 否则一次网络失败会让这段对话永远进不了窗口外的记忆。
      summaryService.schedule(session, memoryTenant.personaId, this.summaryProvider(settings, provider), settings)
      storyArchiveService.schedule(session, memoryRoute, memoryTenant, { messageId: message.id, interrupted: controller.signal.aborted })
    }

    return outcome
  }

  /**
   * 对话结束后异步提炼记忆。
   * 刻意不 await：抽取要再调一次模型，让用户等它毫无意义。
   * 用独立的 AbortController，用户点「停止生成」不应该连记忆抽取一起取消
   * ——那句话已经说完了，事实该记还是要记。
   */
  /**
   * P3：本轮「这句话是谁说的」—— 全仓**唯一**的发送者解析点（A-01 / A-12）。
   *
   * 取值规则（D8 / M8）：
   * - 渠道会话（id 形如 `qq:<uin>:<chatType>:<chatId>`）+ sink 带 senderId → userId = senderId
   * - 其余（桌面 / 无头 / 渠道但取不到发言人）→ userId = ROOT_USER_ID
   *
   * 🔴 不读 session.id 里的 uin：那是**机器人自己**的号，不是发言人。
   * 🔴 senderId 为空串与 null 一律按桌面处理（fail-safe）：宁可用 root，
   *    也不要写一条 userId='' 的孤儿记忆 —— 那种行在面板里看不见，等于黑洞。
   * 🔴 这里**不缓存**激活人设：P4 的 `//switch` 改完 is_active 必须下一轮立刻生效。
   */
  private memoryTenantOf(session: Session, sink: ChatSink): PersonaIdentity {
    const sender = (sink.senderId ?? '').trim()
    const userId = isChannelSessionId(session.id) && sender.length > 0 ? sender : ROOT_USER_ID
    return { userId, personaId: this.activePersonaOf(userId) }
  }

  /**
   * 该用户当前激活的人设；没有记录就**自动注册并激活 default**（D4）。
   *
   * 🔴 这是全仓唯一一处「无人设 → default」的兜底（B2 / A-13）。不要再在别处写第二份：
   *    两处兜底会让「切换人设」在某些轮次落到旧人设上，而且不会有任何测试变红。
   * 🔴 注册必须幂等：upsertPersona 内部是 ON CONFLICT，重复调用不会产生第二行（A-05）。
   * 🔴 不许在这里顺手把 root 也注册一遍：root 只在 userId === 'root' 那一支才走到，
   *    上面的调用已经覆盖它；多写一行等于「任何人解析人设时都去写 root 的表」。
   */
  private activePersonaOf(userId: string): string {
    try {
      const active = memoryService.activePersona(userId)
      if (active) return active
      memoryService.upsertPersona(userId, DEFAULT_PERSONA_ID, true)
      return DEFAULT_PERSONA_ID
    } catch (error) {
      // 人设表坏了不能影响聊天：退回 default，并留一条可诊断的日志
      console.warn('[chat] 人设解析失败，本轮回落 default', error)
      return DEFAULT_PERSONA_ID
    }
  }

  /**
   * P3：把人设历史写进 `persona_chat_history`（D7 的唯一写入点）。
   *
   * 一轮写**两条**：本轮用户原话 + 本轮助手成品。
   *
   * 🔴 `assistantDone` 由调用方按「message.status === 'done' **且** 本轮没被 abort」算好传进来。
   *    真实代码里 abort 走的是 `break` 出循环，**message.status 仍然会被置成 'done'**
   *    （只有 outcome.status 才是 'aborted'）—— 所以只判 message.status 会把半句话写进历史。
   *    这与蓝图 step 1.5 写的「只判 message.status」不同，属实测偏差，已记入完成报告 §五。
   * 🔴 错误轮（status='error'）同理只写 user 一条：出错前那半句不是成品。
   * 🔴 id 用 `sessionId:u|a:messageId`，配合 store 的 INSERT OR REPLACE 保证幂等（T-18）：
   *    同一轮因重试被记录两次也不会变成两行。
   */
  private recordHistory(
    session: Session,
    message: Message,
    tenant: PersonaIdentity,
    assistantDone: boolean,
    storyId: string | null
  ): void {
    // 空租户 = 不写（fail-closed）。这里不做任何默认值兜底：兜底只允许在 activePersonaOf 一处。
    if (!tenant.userId || !tenant.personaId) return
    if (storyId) return

    const parsed = parseChannelKey(session.id)
    const chatType: PersonaHistoryEntry['chatType'] = parsed ? parsed.chatType : 'desktop'
    const chatId = parsed ? parsed.chatId : null
    const now = Date.now()

    const userMessage = [...session.messages].reverse().find((item) => item.role === 'user')
    if (userMessage && userMessage.content.trim()) {
      memoryService.appendHistory({
        id: session.id + ':u:' + userMessage.id,
        userId: tenant.userId,
        personaId: tenant.personaId,
        role: 'user',
        content: userMessage.content.trim(),
        sessionId: session.id,
        chatType,
        chatId,
        createdAt: userMessage.createdAt || now
      })
    }

    if (assistantDone && message.content.trim()) {
      memoryService.appendHistory({
        id: session.id + ':a:' + message.id,
        userId: tenant.userId,
        personaId: tenant.personaId,
        role: 'assistant',
        content: message.content.trim(),
        sessionId: session.id,
        chatType,
        chatId,
        createdAt: now
      })
    }
  }

  private scheduleExtraction(
    session: Session,
    userText: string,
    route: MemoryRoute,
    tenant: PersonaIdentity
  ): void {
    // P2：route 与 tenant 由 runStream 传入，**不在这里重新解析** memoryRouteOf（B2：一处判定）。
    // route.scope 只回答「有没有可写域」：没有归属的条目在面板里看不见，等于黑洞，所以空哨兵就不写。
    // 故事区写进**自己的库**（M11 物理隔离），库内数据行由 tenant 决定。
    if (!route.scope) return
    const stored = settingsStore.get()
    if (!stored.memory?.enabled || !stored.memory.autoExtract) return
    if (!userText.trim()) return

    const lastUser = [...session.messages].reverse().find((m) => m.role === 'user')
    if (!lastUser) return
    // P6 / T12：记下这条用户消息在本分支里的下标 —— 分支记忆可见性靠它判断「产生在分叉点之前还是之后」。
    const sourceMessageIndex = session.messages.indexOf(lastUser)

    const llmSettings = this.effectiveSettings(session, stored)

    // 🔴 句柄必须在 void 之前**同步**拿到：否则异步链里它可能已被 closeStoryMemory 关掉
    //    （删区那一步就会关），于是这一轮的记忆写进一个已经消失的库。
    const target = route.storyId ? storyMemory(route.storyId) : memoryService
    void target
      .extractInBackground({
        sessionId: session.id,
        messageId: lastUser.id,
        userText,
        settings: stored.memory,
        provider: createProvider(llmSettings),
        llmSettings,
        signal: new AbortController().signal,
        tenant,
        sourceMessageIndex: sourceMessageIndex >= 0 ? sourceMessageIndex : null
      })
      .catch((error) => console.warn('[chat] 记忆抽取失败', error))
  }

  /** 单个工具的完整生命周期：策略判定 -> 审批（可能） -> 执行 -> 回写状态。 */
  private async runTool(
    record: ToolCallRecord,
    session: Session,
    message: Message,
    sink: ChatSink
  ): Promise<void> {
    if (!definitionOf(record.name)) {
      record.status = 'error'
      record.error = '模型请求了未注册的工具：' + record.name
      this.emitTool(sink, session, message)
      return
    }

    // ── P9-R3：渠道工具闸门。**按发言人判，不按会话判**（在 permissionGate 之前）──
    //
    // 为什么必须在 permissionGate 之前：
    //  1. 「这个人根本没被授权用工具」比「当前权限模式禁止」更前置、更好懂；
    //  2. permissionGate 在 approve 模式下会 request()，对 QQ 会 emit 一张永远没人点的
    //     审批卡（QqSink 会 presentApproval）。对本来就没权限的人弹卡是纯噪音。
    //
    // 为什么这里不看 session.mode：供给与授权正交（M24）。工具目录照常给模型，
    // 拦的是**执行**，不是**可见性**（J-65）。
    //
    // senderId === null（桌面 / 无头 sink）→ 整体跳过，桌面行为零变化（R3-C12）。
    const senderId = sink.senderId
    if (senderId) {
      const verdict = channelToolVerdict(senderId, session.id)
      if (!verdict.allowed) {
        record.status = 'denied'
        record.error = verdict.reason
        this.emitTool(sink, session, message)
        return
      }
    }

    const decision = permissionGate.evaluate(record.name, record.readOnly)
    if (decision === 'deny') {
      record.status = 'denied'
      record.error = '当前权限策略禁止该操作'
      this.emitTool(sink, session, message)
      return
    }

    if (decision === 'ask') {
      record.status = 'awaiting'
      this.emitTool(sink, session, message)
      const approved = await permissionGate.request(session.id, message.id, record, sink)
      if (!approved) {
        record.status = 'denied'
        // P3 / M03：渠道场景里**没有人在场点卡**（QqSink.canApprove() 恒 false，
        // permissionGate 当场按拒绝结算）。所以不能说「用户拒绝或审批超时」——
        // 那会让模型对群友说「用户不让我做」，而真实原因是「这个环境不走审批」。
        //
        // 🔴 措辞面向模型可转述：不写 canApprove / permissionGate 这类内部术语
        //    （这条 error 会作为 role:'tool' 的消息回喂给模型）。
        // 🔴 canApprove 是**方法**，写成属性会永远 truthy（A-08 对照物盯着桌面那条）。
        record.error = sink.canApprove()
          ? '用户拒绝或审批超时'
          : '当前环境不支持交互式审批（渠道会话没有审批卡），需要副作用操作时已被直接拒绝。' +
            '如果用户在场，请让他在桌面端设置里把权限模式改为「完全访问」，或改用只读工具。'
        this.emitTool(sink, session, message)
        return
      }
    }

    record.status = 'running'
    record.startedAt = Date.now()
    this.emitTool(sink, session, message)

    // P6 G5 的落点：toolScopeOf 在零工作区时抛错。
    // 这里必须就地收敛成**工具级失败**，不能让它冒到 runStream：
    //   - 冒上去 = 整轮 message.status 变 error，而这条 record 永远停在 'running'，
    //     界面上是一张转不完的工具卡（真实可复现，不是理论问题）；
    //   - 就地收敛 = 工具卡显示失败原因，模型能读到它并回一句「请先建工作区」。
    // 关键点与蓝图一致：**绝不会**带着空 root 去执行工具。
    let result
    try {
      result = await executeTool(record.name, record.arguments, {
        scope: this.toolScopeOf(session)
      })
    } catch (error) {
      record.durationMs = Date.now() - record.startedAt
      record.status = 'error'
      record.result = null
      record.error = error instanceof Error ? error.message : String(error)
      this.emitTool(sink, session, message)
      return
    }

    record.durationMs = Date.now() - record.startedAt
    record.status = result.ok ? 'ok' : 'error'
    record.result = result.ok ? result.output : null
    record.error = result.ok ? null : result.output
    this.emitTool(sink, session, message)
  }

  private async buildPayload(
    session: Session,
    memoryBlock: string,
    clockBlock: string,
    toolsEnabled: boolean,
    story: StoryPrompt | null,
    personaId: string,
    contextOnly = false,
    history = summaryService.historyOf(session, personaId),
    budgetParts?: { storyBudgetTokens?: number; storyBlock?: string; retainedStoryBlock?: string }
  ): Promise<LlmMessage[]> {
    const payload: LlmMessage[] = []

    // P3：桥接静态资产由 ST 卡负责；仅保留本故事背景和用户画像等事实。
    if (contextOnly) {
      if (story?.background?.trim()) payload.push({ role: 'system', content: '【本故事背景与剧本设定】\n' + story.background.trim() })
      if (story?.profile?.trim()) payload.push({ role: 'system', content: story.profile.trim() })
    }

    // 提示词按角色 + 模式现场拼：shared/base -> soul -> worldbook -> styles/<mode>
    if (!contextOnly) try {
      // toolsEnabled 显式透传（C22）：不挂到 session 上——buildPayload 在工具循环里每轮
      // 都调用，隐式状态会漂；挂 session 还会污染三端契约。
      const system = promptStore.compose(session.characterId, session.mode, {
        toolsEnabled,
        // 只有故事会话才有这一段；非故事会话传 undefined，compose 的缺省行为逐字不变
        ...(story ? { story } : {})
      })
      if (system) payload.push({ role: 'system', content: system })
    } catch (error) {
      console.warn('[chat] 系统提示词组装修复失败', error)
    }

    // 时间作为独立的一段 system 注入，理由和记忆一样：
    // 它是「事实」不是「人格」，而且会过期——用户改提示词文件时不该碰它，
    // 它也不该出现在 Prompt/ 目录里让用户误以为是可编辑的人设文本。
    // 必须在人格之后：越靠后越贴近这次回答，时间必须压过人设里的任何时间描述。
    if (clockBlock) payload.push({ role: 'system', content: clockBlock })

    // 记忆作为独立的一段 system 注入，不拼进人格提示词。
    // 理由：人格是「怎么说话」，记忆是「已经知道什么」，两者的生命周期
    // 和可撤销性完全不同——用户删掉一条记忆，不该动到人格文件。
    if (memoryBlock) payload.push({ role: 'system', content: memoryBlock })

    // P4.8：唯一新增注入，事实 → 故事原文 → 摘要 → 原历史；普通会话不触库。
    if (session.mode === 'story' && session.storyId) try {
      const visibility = branchVisibility(session.storyId, session.id)
      const guard = settingsStore.get().summary?.windowCount ?? 80
      const storyBlock = budgetParts?.retainedStoryBlock ?? await storyMemory(session.storyId).buildStoryContextBlock(
        session, budgetParts?.storyBudgetTokens === undefined ? settingsStore.get().storyRecall
          : { ...settingsStore.get().storyRecall, budgetTokens: budgetParts.storyBudgetTokens }, {
          storyId: session.storyId, branchId: session.id,
          tenants: [{ userId: ROOT_USER_ID, personaId }], bounds: visibility.bounds,
          recentMessageIds: new Set((guard > 0 ? history.slice(-guard) : []).map((message) => message.id))
        })
      if (budgetParts) budgetParts.storyBlock = storyBlock
      if (storyBlock) payload.push({ role: 'system', content: storyBlock })
    } catch { /* 回顾增强失败不影响同一条生成链路。 */ }

    // 对话层记忆：把窗口外的对话压成四段文本，作为最后一段 system。
    // 顺序是刻意的 —— 人格 → 时间 → RAG 事实 → 对话摘要 → 历史。
    // 越靠后越贴近这次回答：记忆回答「用户是谁」，摘要回答「刚才聊到哪」，
    // 后者离当前这轮更近，权重必须更高（docs/01 §5 的注入顺序约定）。
    const summaryBlock = summaryService.systemBlock(session, personaId)
    if (summaryBlock) payload.push({ role: 'system', content: summaryBlock })

    // 历史只下发窗口内的部分：游标之前的内容已经在摘要里了。
    // historyOf 返回的是 session.messages 的切片，不复制、不改原数组。
    payload.push(...sessionHistoryToLlm({ messages: history }))
    return payload
  }

  /**
   * 会话实际生效的工具边界：权限模式（全局）+ 工作区根目录（按会话）。
   *
   * 每次执行工具都重算，而不是启动时缓存：用户可能在对话进行中切了权限模式，
   * 也可能改了工作区名/路径——下一步调用必须立刻按新值走。
   *
   * P6 G5：零工作区时**绝不能返回空根**。空根会让文件工具在进程 cwd 里乱撞，
   * 那比直接报错危险得多。这里提前抛，错误文案原样展示给用户
   * （runStream 的 catch 会把它收敛成 status:'error' 的 outcome，不会漏成未捕获 rejection）。
   */
  private toolScopeOf(session: Session): ToolScope {
    const settings = settingsStore.get()
    const workspace = resolveWorkspace(settings, session.workspaceId)
    // P3 / M21：渠道会话由 QQ 消息驱动出现，用户无法在侧栏给它选工作区，
    // 所以它有自己的「渠道工作区根」——缺省 userData/workspace，可在渠道控制台改。
    //
    // 🔴 这不是放宽检查：渠道本来就该有一个确定目录，只是以前从没定义过它。
    //    真正「没有工作区」的桌面会话仍然抛下面那个原错误（对照物 A-03 盯着它）。
    // 🔴 顺序敏感：必须**先** `!workspace` 再判渠道身份。
    //    无条件对渠道返回渠道根，会让「已绑定工作区的渠道会话」丢掉自己的绑定（A-05 盯着它）。
    if (!workspace && isChannelSessionId(session.id)) {
      const dir = settings.channelWorkspaceDir?.trim() || defaultChannelWorkspaceDir()
      return { mode: settings.permission.mode, root: dir }
    }
    if (!workspace) {
      throw new Error('当前没有工作区，Agent 模式无法执行工具。请先在侧栏新建一个工作区。')
    }
    return { mode: settings.permission.mode, root: workspace.dir }
  }

  /** 摘要独立档案只作用于摘要；留空或已删除时复用本轮 provider。 */
  private summaryProvider(settings: Settings, fallback: ReturnType<typeof createProvider>): ReturnType<typeof createProvider> {
    const profileId = settings.summary?.profileId
    if (!profileId) return fallback
    // resolveProfile 自带默认回退；先检查指定 id，避免套用失效档案的模型。
    if (!settings.modelProfiles.some(item => item.id === profileId)) {
      console.warn('[summary] 指定的模型档案已失效，沿用当前会话模型')
      return fallback
    }
    const { profile, model } = resolveProfile(settings, profileId, settings.summary?.model)
    if (!profile) {
      console.warn('[summary] 模型档案不可用，沿用当前会话模型')
      return fallback
    }
    const summarySettings: Settings = {
      ...settings,
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey ?? '',
      model,
      temperature: profile.temperature
    }
    const provider = createProvider(summarySettings)
    // 工厂返回无状态适配器，实际凭据读取自每次 request.settings。
    // 只为摘要绑定请求配置；保留消息、取消信号与工具参数，绝不改主会话 settings。
    return {
      ...provider,
      stream: (request) => provider.stream({ ...request, settings: summarySettings })
    }
  }

  /** 会话模型以档案为真源，未指定时回落到默认档案。 */
  private effectiveSettings(session: Session, stored: Settings): Settings {
    const { profile, model } = resolveProfile(stored, session.modelProfileId, session.modelId)
    if (!profile) return stored
    return {
      ...stored,
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      apiKey: profile.apiKey,
      model,
      temperature: profile.temperature
    }
  }

  /** 取本轮用户最新一句话，作为记忆检索的 query */
  private latestUserText(session: Session): string {
    for (let i = session.messages.length - 1; i >= 0; i -= 1) {
      const message = session.messages[i]
      // 跳过本轮末尾的空助手占位；遇到已存在的上一轮助手便到达队列边界。
      if (message.role === 'assistant' && i < session.messages.length - 1) return ''
      if (message.role === 'user' && message.content.trim()) return message.content
    }
    return ''
  }

  /**
   * 故事区的提示词取值点（P5 / T6）—— 全仓**唯一**一处把 story.json + profile.md
   * 变成 compose() 入参的地方。
   *
   * 🔴 与 memoryRouteOf 的边界必须记清：记忆走 memoryRouteOf（库 + 域），
   *    提示词走本函数（世界书 + 画像）。**不许合并**，也不许互相调用 ——
   *    它们读同一个 story.json，但输出语义完全不同。
   * 🔴 以 mode 为准：一个会话可能带 storyId 却被 updateSession 改成 chat，
   *    那种状态不该再吃故事设定。
   */
  private storyPromptOf(session: Session): StoryPrompt | null {
    const storyId = session.storyId ?? ''
    if (!storyId || session.mode !== 'story') return null
    let meta: StoryMeta | null = null
    try {
      meta = storyStore.get(storyId)
    } catch (error) {
      // 形状非法（assertStoryId 抛）= 不属于任何故事区，fail-closed
      console.warn('[chat] 故事区元信息读取失败：' + storyId, error)
      return null
    }
    if (!meta) return null
    return {
      worldbookDir: resolveWorldbookDir(meta),
      worldbookMode: meta.worldbookMode ?? STORY_WORLDBOOK_MODE_DEFAULT,
      profile: readTextIfExists(storyProfilePath(storyId)),
      background: meta.background ?? ""
    }
  }

  /**
   * 召回并拼块。
   *
   * 🔴 两条分工不许互换：**storyId 决定物理库，PersonaIdentity 决定库内数据行**。
   *    故事库与主库换错时，租户对不对已经不重要了。
   * 🔴 tenants 必须原样透传且非空：空租户在这里就返回空串，不往下游传（fail-closed）。
   */
  private async recallMemory(
    query: string,
    config: Settings['memory'],
    route: MemoryRoute,
    tenants: PersonaIdentity[],
    visible?: (entry: { sourceSessionId: string | null; sourceMessageIndex?: number | null }) => boolean
  ): Promise<string> {
    if (!config?.enabled) return ''
    if (!query.trim()) return ''
    if (!route.scope || tenants.length === 0) return ''
    if (route.storyId) return storyMemory(route.storyId).buildContextBlock(query, config, tenants, visible)
    return memoryService.buildContextBlock(query, config, tenants, visible)
  }

  /**
   * 工具状态更新。
   *
   * 不再判断 isDestroyed：这个判断现在住在 sink 里（窗口 sink 的 post），
   * 因为只有 sink 知道自己背后是窗口还是"没有窗口"。
   */
  private emitTool(sink: ChatSink, session: Session, message: Message): void {
    const update: ChatToolUpdate = {
      sessionId: session.id,
      messageId: message.id,
      calls: cloneCalls(message.toolCalls)
    }
    sink.tool(update)
  }

  private get file(): string {
    return join(app.getPath('userData'), 'sessions.json')
  }

  private ensureLoaded(): void {
    if (this.loaded) return
    this.loaded = true
    try {
      if (!existsSync(this.file)) return
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Session[]
      if (!Array.isArray(parsed)) throw new Error('会话存档格式无效')
      const settings = settingsStore.get()
      // 老会话没有 workspaceId（单工作区时代）：绑到当前活动工作区，
      // 否则老会话的文件工具会找不到落点。
      // P6：渠道会话的 null 必须保住 —— 它不该有文件边界，落成活动工作区就跑到用户当前目录里去了。
      const fallbackWorkspaceId = resolveWorkspace(settings, null)?.id ?? null
      this.sessions = Array.isArray(parsed)
        ? parsed.map((session) => ({
            ...session,
            mode: normalizeMode(session.mode),
            characterId: session.characterId || settings.defaultCharacterId,
            workspaceId: session.workspaceId ?? (isChannelSessionId(session.id) ? null : fallbackWorkspaceId),
            storyId: keptStoryIdOf(session)
          }))
        : []
      if (this.settleInterrupted(this.sessions) > 0) this.persist()
    } catch (error) {
      this.historyReadFailed = true
      console.warn('[chat] 会话历史读取失败，已从空列表启动', error)
      this.sessions = []
    }
  }

  /**
   * 读盘时收敛「上次没跑完」的回复（用户 2026-11-14）。
   *
   * 应用被关掉 / 崩溃 / 渲染进程重载时，sessions.json 里会留下 status:'streaming' 的回复：
   * 重启后没有任何东西会把它推到 done，界面上就是一串永远在动的省略号 —— 用户以为它还在生成，
   * 而它其实永远不会动（同一份数据也进不了摘要：isReadableMessage 会把 streaming 判成不可读）。
   * 这里统一改成 'error' 并写明原因，界面于是变成「中断了 · 可以重试」。
   *
   * 🔴 只处理**没有在跑**的会话：主进程里还有一轮在跑时（比如渲染进程 reload）不许改，
   *    那一条会正常收到 done，改成 error 反而会让用户看到一条假的失败。
   */
  private settleInterrupted(sessions: Session[]): number {
    let settled = 0
    for (const session of sessions) {
      if (this.inflight.has(session.id)) continue
      for (const message of session.messages) {
        if (message.status !== 'streaming') continue
        message.status = 'error'
        message.error = message.error || INTERRUPTED_NOTICE
        settled += 1
      }
    }
    return settled
  }

  private persist(): void {
    if (this.importSnapshot) return
    try {
      this.writeSessions(false)
      this.historyReadFailed = false
    } catch (error) {
      console.error('[chat] 会话落库失败', error)
    }
  }

  private writeSessions(strict: boolean): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = this.file + (strict ? '.' + randomUUID() + '.tmp' : '.tmp')
    try {
      writeFileSync(tmp, JSON.stringify(this.sessions, null, 2), { encoding: 'utf8', ...(strict ? { flag: 'wx' } : {}) })
      renameSync(tmp, this.file)
    } catch (error) {
      if (strict && (error as NodeJS.ErrnoException).code !== 'EEXIST') {
        try { rmSync(tmp, { force: true }) } catch (cleanupError) {
          console.error('[chat] 导入临时文件清理失败', cleanupError)
        }
      }
      throw error
    }
  }
}

/**
 * 读盘时保住会话上的 storyId（P4 §4.10 e）。
 *  - 老会话没有该字段 → 保持 `undefined`（**不要补 null**，那会变成「显式不属于」的第二种真值）
 *  - 有 storyId 但目录已不存在 → **保留字段、只 warn**（不静默改写用户数据）
 *  - 形状非法 → 丢弃（fail-closed，绝不把它当故事会话）
 */
function keptStoryIdOf(session: Session): string | undefined {
  const storyId = typeof session.storyId === 'string' ? session.storyId.trim() : ''
  if (!storyId || !isStoryId(storyId)) return undefined
  try {
    if (!existsSync(storyDir(storyId))) {
      console.warn('[chat] 故事区目录不存在，保留会话上的 storyId 不改写：' + storyId)
    }
  } catch (error) {
    console.warn('[chat] 故事区路径解析失败', error)
  }
  return storyId
}

/**
 * 读一小段用户文本（P5：故事画像 profile.md）。
 * 缺文件 / 不是文件 / 读失败 → 空串，绝不抛：少一个用户文件不能让整轮对话挂掉（M09）。
 */
function readTextIfExists(filePath: string): string {
  try {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) return ''
    return readFileSync(filePath, 'utf8').trim()
  } catch {
    return ''
  }
}

function normalizeMode(value: unknown): ConversationMode {
  // P4：不认 'story' 的话，故事会话会被**静默**归一化成 chat ——
  // 于是它拿 chat 的提示词、进「最近」列表、还能被 chat 增强放行工具，而且没有任何东西会报错。
  if (value === 'agent') return 'agent'
  if (value === 'story') return 'story'
  return 'chat'
}

function toRecord(call: { id: string; name: string; arguments: string }): ToolCallRecord {
  const definition = definitionOf(call.name)
  return {
    id: call.id,
    name: call.name,
    title: definition ? definition.title : call.name,
    readOnly: definition ? definition.readOnly : true,
    arguments: call.arguments,
    status: 'awaiting',
    result: null,
    error: null,
    startedAt: 0,
    durationMs: null
  }
}

function cloneCalls(calls: ToolCallRecord[] | undefined): ToolCallRecord[] {
  return (calls ?? []).map((call) => ({ ...call }))
}

/**
 * 会话历史 → 模型消息（纯函数）。
 *
 * 旁白作为 assistant 历史保留时间顺序，以「系统旁白：」区分舞台说明与角色台词。
 * system 历史消息继续跳过（它们由 buildPayload 的动态段负责重拼）。
 */
export function sessionHistoryToLlm(session: Pick<Session, 'messages'>): LlmMessage[] {
  const messages: LlmMessage[] = []
  for (const message of session.messages) {
    if (message.role === 'system') continue
    if (message.role === 'narration') {
      if (message.content.trim()) messages.push({ role: 'assistant', content: '系统旁白：' + message.content.trim() })
      continue
    }

    if (message.role === 'assistant' && message.toolCalls && message.toolCalls.length > 0) {
      messages.push({
        role: 'assistant',
        content: message.content,
        toolCalls: message.toolCalls.map((call) => ({
          id: call.id,
          name: call.name,
          arguments: call.arguments
        }))
      })
      for (const call of message.toolCalls) {
        messages.push({
          role: 'tool',
          toolCallId: call.id,
          toolName: call.name,
          content:
            call.status === 'ok'
              ? (call.result ?? '')
              : '工具未成功执行（' + call.status + '）：' + (call.error ?? '无错误信息')
        })
      }
      continue
    }

    if (!message.content) continue
    messages.push({ role: message.role, content: message.content })
  }
  return messages
}

/** 读盘时给「上次没跑完」的回复写的原因（见 settleInterrupted） */
export const INTERRUPTED_NOTICE = '上次生成没有跑完（应用被关闭或崩溃），可以重试这一轮。'

function cloneMessage(message: Message): Message {
  return { ...message, toolCalls: cloneCalls(message.toolCalls) }
}

function cloneSession(session: Session): Session {
  return {
    ...session,
    ...(session.importedFrom ? { importedFrom: { ...session.importedFrom } } : {}),
    messages: session.messages.map(cloneMessage)
  }
}

function deriveTitle(content: string): string {
  const single = content.replace(/\s+/g, ' ').trim()
  return single.length > 18 ? single.slice(0, 18) + '…' : single
}

export const chatService = new ChatService()
