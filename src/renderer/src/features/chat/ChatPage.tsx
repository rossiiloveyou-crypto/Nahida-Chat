import { useCallback, useEffect, useRef, useState } from 'react'
import type { ComposerHandle } from './components/Composer'
import { providerMeta } from '@shared/constants'
import { bridgeEligible } from '@shared/bridge'
import { isChannelSessionId } from '@shared/channels'
import type { ConversationMode, ModelProfileCatalog } from '@shared/types'
import { ApprovalCard } from './components/ApprovalCard'
import { Composer } from './components/Composer'
import { EmptyState } from './components/EmptyState'
import { MessageList } from './components/MessageList'
import { useChatStore } from './store'
import { StoryDrawer } from '../story/StoryDrawer'
import { NewStoryDialog } from '../story/NewStoryDialog'
import { useStoryStore } from '../story/store'
import { useSettings } from '../settings/useSettings'
import { usePromptLibrary } from '../settings/usePromptLibrary'
import { useWorkspaces } from '../workspace/useWorkspaces'
import { useDisplayScripts } from './markdown/useDisplayScripts'
import { ExportDialog } from '../transfer/ExportDialog'

const MODE_LABEL: Record<ConversationMode, string> = { chat: 'Chat', agent: 'Agent', story: '故事' }

export function ChatPage({ onOpenDrawer, drawerOpen = false }: { onOpenDrawer?: () => void; drawerOpen?: boolean }) {
  const init = useChatStore((s) => s.init)
  const ready = useChatStore((s) => s.ready)
  const sessions = useChatStore((s) => s.sessions)
  const activeId = useChatStore((s) => s.activeId)
  const streamingId = useChatStore((s) => s.streamingId)
  const approval = useChatStore((s) => s.approval)
  const error = useChatStore((s) => s.error)
  const send = useChatStore((s) => s.send)
  const narrate = useChatStore((s) => s.narrate)
  const queueMessage = useChatStore((s) => s.queueMessage)
  const requestReply = useChatStore((s) => s.requestReply)
  const stop = useChatStore((s) => s.stop)
  const createSession = useChatStore((s) => s.createSession)
  const updateSession = useChatStore((s) => s.updateSession)
  const respondApproval = useChatStore((s) => s.respondApproval)
  const retry = useChatStore((s) => s.retry)
  const removeMessage = useChatStore((s) => s.removeMessage)
  const updateMessage = useChatStore((s) => s.updateMessage)
  const resendFrom = useChatStore((s) => s.resendFrom)
  const [editing, setEditing] = useState(false)
  const composerRef = useRef<ComposerHandle>(null)
  const dismissError = useChatStore((s) => s.dismissError)
  const fail = useChatStore((s) => s.fail)
  const { settings, save: saveSettings } = useSettings()
  const { library } = usePromptLibrary()
  const { catalog: workspaceCatalog, pickDirectory, save: saveWorkspace } = useWorkspaces()
  // P3：显示层脚本清单（ST 的 regex_scripts）。**只在这里取一次**，往下传，不按消息取。
  const displayScripts = useDisplayScripts()
  // P6 §4.6：模式真源在 store，侧栏也要读它（它决定工作区段显不显示）
  const draftMode = useChatStore((s) => s.draftMode)
  const setDraftMode = useChatStore((s) => s.setDraftMode)
  const [catalog, setCatalog] = useState<ModelProfileCatalog>({ profiles: [], defaultProfileId: null })
  // 还没有会话时选的模型先存在这里，建会话时一起带进去
  const [draftModel, setDraftModel] = useState<{ profileId: string; modelId: string } | null>(null)
  // 同理，还没有会话时选的工作区也先暂存
  const [draftWorkspaceId, setDraftWorkspaceId] = useState<string | null>(null)
  // 还没有会话时选的角色也先暂存：第一条消息建会话时一起带进去
  const [draftCharacterId, setDraftCharacterId] = useState<string | null>(null)
  // P7：检索命中后要滚动并高亮那条消息，2 秒后自动清除（淡出）
  const focusMessageId = useStoryStore((s) => s.focusMessageId)
  const setFocusMessageId = useStoryStore((s) => s.setFocus)
  const stories = useStoryStore((s) => s.stories)
  const storyError = useStoryStore((s) => s.error)
  const refreshStories = useStoryStore((s) => s.refreshStories)
  const openStory = useStoryStore((s) => s.openStory)
  const [storyDialogOpen, setStoryDialogOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)

  useEffect(() => {
    void init()
  }, [init])

  // P7：检索命中高亮 2 秒后自动淡出（滚动由 MessageList 负责）
  useEffect(() => {
    if (!focusMessageId) return
    const timer = window.setTimeout(() => setFocusMessageId(null), 2000)
    return () => window.clearTimeout(timer)
  }, [focusMessageId, setFocusMessageId])

  // 角标要跟着 composer 里刚换的模型走，所以档案列表也要一份
  useEffect(() => {
    let alive = true
    window.nahida.modelProfiles
      .list()
      .then((next) => {
        if (alive) setCatalog(next)
      })
      .catch(() => {
        if (alive) setCatalog({ profiles: [], defaultProfileId: null })
      })
    return () => {
      alive = false
    }
  }, [])

  const active = sessions.find((s) => s.id === activeId) ?? null
  const messages = active ? active.messages : []
  const channelReadOnly = Boolean(active && isChannelSessionId(active.id))
  const storyLanding = !active && draftMode === 'story'
  const canPreSend = !channelReadOnly && !storyLanding
  const preSend = canPreSend && active?.preSend === true
  const modelLocked = Boolean(active && settings && bridgeEligible(active, settings))
  const streaming = streamingId !== null && streamingId === activeId
  const pendingApproval = approval && approval.sessionId === activeId ? approval : null

  // 会话指定的档案优先；没指定就看默认档案；都没有才回落到扁平镜像字段
  const headerProfile =
    catalog.profiles.find((item) => item.id === (active?.modelProfileId ?? draftModel?.profileId)) ??
    catalog.profiles.find((item) => item.id === catalog.defaultProfileId) ??
    catalog.profiles[0] ??
    null
  const chosenProfileId = active?.modelProfileId ?? draftModel?.profileId ?? null
  const chosenModelId = active?.modelId ?? draftModel?.modelId ?? null
  const headerModel =
    (chosenModelId && headerProfile?.models.includes(chosenModelId) ? chosenModelId : null) ??
    headerProfile?.defaultModel ??
    ''
  const providerLabel = headerProfile
    ? providerMeta(headerProfile.provider).label
    : settings
      ? providerMeta(settings.provider).label
      : '演示模式'
  const modelHint = headerModel ? ' · ' + headerModel : ''

  // 工作区的解析顺序和模型一致：会话自己的 > 草稿 > 活动工作区 > 清单第一条
  const workspaceId =
    active?.workspaceId ??
    draftWorkspaceId ??
    workspaceCatalog.activeWorkspaceId ??
    workspaceCatalog.workspaces[0]?.id ??
    null
  const activeWorkspace = workspaceCatalog.workspaces.find((item) => item.id === workspaceId) ?? null

  const activeMode: ConversationMode = active ? active.mode : draftMode
  useEffect(() => {
    if (storyLanding) void refreshStories()
  }, [storyLanding, refreshStories])
  /**
   * P6 G3：Agent 模式下一个工作区都没有时必须拦住输入。
   *
   * 判据取**清单是否为空**，而不是 workspaceId 是否为空：workspaceId 有四级回落，
   * 清单为空时它才是 null；用清单长度更直接，也覆盖「会话绑的 workspaceId 已失效」。
   */
  const needsWorkspace = activeMode === 'agent' && workspaceCatalog.workspaces.length === 0
  /**
   * 角色解析顺序：会话自己的 > 首页草稿 > 设置里的「新对话默认」。
   *
   * 🔴 会话上写着就用会话的。切换角色是**写进会话**的，不能被设置里的默认值盖掉 ——
   *    否则切完看上去像没生效（下次渲染又读回默认角色）。
   */
  const characters = library?.characters ?? []
  const characterId = active?.characterId ?? draftCharacterId ?? settings?.defaultCharacterId ?? ''
  /**
   * 故事会话的角色归**故事区**（story.json 里那份 meta，故事卡片与设置页都读它）。
   * 在会话上私改会让卡片标签、其它分支跟它三者各说各话，所以故事里只展示不给改。
   */
  const characterLocked = Boolean(active?.storyId)
  /**
   * 角色显示名。兜底用 id 而不是写死「纳西妲」：角色是用户自建目录，
   * Prompt 里没有她时显示 id 至少能让人看出「会话指向哪个目录」。
   */
  const characterName = characters.find((item) => item.id === characterId)?.name ?? (characterId || '未选角色')

  // 没有会话时发第一条消息：先按首页选中的模式建会话，再发
  const handleSend = async (text: string): Promise<void> => {
    if (editing || channelReadOnly || storyLanding) return
    if (!active) {
      await createSession({
        mode: draftMode,
        workspaceId: workspaceId,
        modelProfileId: draftModel?.profileId ?? null,
        modelId: draftModel?.modelId ?? null,
        // 首页选的角色一路带到新会话：不传的话主进程会用 defaultCharacterId，
        // 用户刚在草稿态点过的角色就会被悄悄丢掉
        ...(characterId ? { characterId } : {})
      })
      await useChatStore.getState().send(text)
      return
    }
    if (preSend) await queueMessage(text)
    else await send(text)
  }

  const handlePreSendChange = async (enabled: boolean): Promise<void> => {
    if (!canPreSend || streaming || editing) return
    try {
      if (!active) {
        await createSession({ mode: draftMode, workspaceId,
          modelProfileId: draftModel?.profileId ?? null, modelId: draftModel?.modelId ?? null,
          ...(characterId ? { characterId } : {}) })
      }
      await useChatStore.getState().updateSession({ preSend: enabled })
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }

  // 旁白只在故事会话出现，所以这里不做“无会话先建区”的分支
  const handleNarrate = async (text: string): Promise<void> => {
    if (!active?.storyId || editing || channelReadOnly) return
    await narrate(text)
  }

  // 换模型：有会话就写进会话，没有就先记在草稿上
  const handlePickModel = (profileId: string, modelId: string): void => {
    if (modelLocked) return
    if (!active) {
      setDraftModel({ profileId, modelId })
      return
    }
    void updateSession({ modelProfileId: profileId, modelId })
  }

  // 换工作区：有会话就写进会话，没有就先记在草稿上
  const handlePickWorkspace = (nextId: string): void => {
    setDraftWorkspaceId(nextId)
    if (!active) return
    void updateSession({ workspaceId: nextId })
  }

  /**
   * 切换这个对话由哪个角色扮演 —— 对话页**唯一**的角色入口。
   *
   * 三件事同时发生，缺一件都会让「切了好像没切」：
   *  1. 无会话时记草稿：下一条消息建会话时带进 characterId；
   *  2. 有会话时写进会话（主进程会校验目录真实存在，拼错不静默丢人格）；
   *  3. 写成「新对话默认角色」：只有这样一个入口才说得通 ——
   *     新建对话跟随最后一次选择，而不是把角色重置回设置里那个默认值。
   *     这正是本次要改掉的老行为（以前只能靠新建对话换角色，换回来还得再新建一次）。
   *
   * 顺序刻意是「先会话、后默认」：会话没换成（比如正在生成）就别动默认值，
   * 否则会话一套、默认一套，下次新建对话突然又换了人。
   */
  const handlePickCharacter = async (nextId: string): Promise<void> => {
    if (!nextId || nextId === characterId) return
    if (active) {
      try {
        await updateSession({ characterId: nextId })
      } catch (cause) {
        fail(cause instanceof Error ? cause.message : String(cause))
        return
      }
    }
    setDraftCharacterId(nextId)
    void saveSettings({ defaultCharacterId: nextId })
  }

  /**
   * P6 G3/G4：零工作区时点输入区 -> 直接弹系统目录选择框建一个。
   *
   * 复用 WorkspaceSection 的建区逻辑（pickDirectory + save），不新写一套：
   * 两套建区路径迟早会在「目录去重 / 名字回落」这类规则上分叉。
   * 建完 useWorkspaces 会 publish 新清单，needsWorkspace 立刻变 false，输入框自动解禁。
   */
  const handleCreateWorkspace = async (): Promise<void> => {
    try {
      const dir = await pickDirectory()
      if (!dir) return
      await saveWorkspace({ name: '', dir })
    } catch {
      // 失败原因由 useWorkspaces 写进 error，侧栏会显示；这里不应该阻断输入区
    }
  }

  // 空会话才允许切模式；有消息就只能新建对话
  const handleModeChange = async (mode: ConversationMode): Promise<void> => {
    if (streaming || active?.storyId || messages.length > 0) return
    setDraftMode(mode)
    // 故事是下一步的创建入口，不把既有空会话改成缺 storyId 的故事会话。
    if (mode === 'story') {
      useChatStore.setState({ activeId: null, error: null })
      return
    }
    if (!active || messages.length > 0) return
    try {
      await updateSession({ mode })
    } catch {
      // 空会话切换失败时保留本地选择，下次建会话仍按它来
    }
  }

  const fillOption = useCallback((text: string) => {
    if (!ready || streaming || editing || channelReadOnly) return
    composerRef.current?.fillOption(text)
  }, [ready, streaming, editing, channelReadOnly])

  return (
    <section className="chat-page">
      <header className="chat-header" data-ui-region="A 对话头部">
        {onOpenDrawer && <button type="button" className="phone-menu-button" aria-label="打开会话列表"
          aria-controls="chat-sidebar" aria-expanded={drawerOpen} data-ui-target="打开会话列表" onClick={onOpenDrawer}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>}
        <div>
          <h2 className="chat-header__title">
            {active?.storyId && <span className="chat-header__badge">故事</span>}
            {active ? active.title : 'Nahida Chat'}
          </h2>
          <div className="chat-header__subtitle">
            {ready ? (messages.length > 0 ? messages.length + ' 条消息' : '准备就绪') : '正在载入…'}
            {activeWorkspace && (
              <>
                <span className="chat-header__sep">·</span>
                <span className="chat-header__workspace" title={activeWorkspace.dir}>
                  {activeWorkspace.name}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="chat-header__chips" data-ui-target="模式与模型角标">
          <span className={activeMode === 'agent' ? 'mode-chip is-agent' : 'mode-chip'}>
            {MODE_LABEL[activeMode]}
          </span>
          <span className="model-chip">
            <span className="model-chip__dot" />
            {providerLabel}
            {modelHint}
          </span>
        </div>
        <div className="chat-header__actions" data-ui-target="对话头部操作">
          <button type="button" data-ui-target="对话更多" aria-label="更多：导出对话" title="导出对话" onClick={() => setExportOpen(true)}>⋯</button>
        </div>
      </header>

      {error && (
        <div className="error-bar">
          <span>请求失败：{error}</span>
          <button onClick={dismissError}>忽略</button>
        </div>
      )}

      {/**
       * P7：故事会话的空态**绝不能**走 EmptyState ——
       * 那会把 Chat/Agent 滑块塞进故事里，handleModeChange 还能把 story 会话改成 chat。
       */}
      {/* P7：消息区与抽屉并排。抽屉不能盖住输入区（否则检索时连输入框都看不见）。 */}
      <div className="chat-body">
        {/**
         * P7：故事会话的空态**绝不能**走 EmptyState ——
         * 那会把 Chat/Agent 滑块塞进故事里，handleModeChange 还能把 story 会话改成 chat。
         */}
        {messages.length === 0 && active?.storyId ? (
          <div className="empty-state empty-state--story">
            <p className="empty-state__desc">这个故事还没有消息。在下方输入框继续写下去。</p>
          </div>
        ) : messages.length === 0 ? (
          <EmptyState
            mode={activeMode}
            onModeChange={(mode) => void handleModeChange(mode)}
            disabled={streaming}
            stories={[...stories].sort((a, b) => (b.lastActiveAt || b.createdAt) - (a.lastActiveAt || a.createdAt))}
            storyError={storyError}
            onNewStory={storyLanding ? () => setStoryDialogOpen(true) : undefined}
            onOpenStory={(storyId) => void openStory(storyId)}
          />
        ) : (
          <MessageList
            key={activeId}
            messages={messages}
            readOnly={channelReadOnly}
            onUpdate={updateMessage}
            onResend={resendFrom}
            onEditingChange={setEditing}
            onSelectOption={fillOption}
            focusMessageId={focusMessageId}
            isStreaming={streaming}
            displayScripts={displayScripts}
            onRetry={(messageId) => void retry(messageId)}
            onRemove={(messageId) => void removeMessage(messageId)}
          />
        )}

        {active?.storyId && <StoryDrawer storyId={active.storyId} title={active.title} />}
      </div>

      {pendingApproval && (
        <div className="approval-dock">
          <ApprovalCard
            ticket={pendingApproval}
            onRespond={(approved, remember) => void respondApproval(approved, remember)}
          />
        </div>
      )}

      {storyLanding && storyDialogOpen && <NewStoryDialog onClose={() => setStoryDialogOpen(false)} />}
      {exportOpen && <ExportDialog sessionId={activeId ?? undefined} onClose={() => setExportOpen(false)} />}

      {!storyLanding && <Composer
        ref={composerRef}
        disabled={!ready || editing || channelReadOnly}
        streaming={streaming}
        onSend={(text) => void handleSend(text)}
        onNarrate={(text) => void handleNarrate(text)}
        canNarrate={Boolean(active?.storyId)}
        canPreSend={canPreSend}
        preSend={preSend}
        onPreSendChange={(enabled) => void handlePreSendChange(enabled)}
        onRequestReply={() => { if (canPreSend && !editing && !streaming) void requestReply() }}
        onStop={() => void stop()}
        draftProfileId={chosenProfileId}
        draftModelId={chosenModelId}
        onPickModel={handlePickModel}
        modelLocked={modelLocked}
        characterId={characterId || null}
        characterName={characterName}
        characters={characters}
        onPickCharacter={(nextId) => void handlePickCharacter(nextId)}
        characterLocked={characterLocked}
        workspaceId={workspaceId}
        onPickWorkspace={handlePickWorkspace}
        needsWorkspace={needsWorkspace}
        onCreateWorkspace={() => void handleCreateWorkspace()}
      />}
    </section>
  )
}
