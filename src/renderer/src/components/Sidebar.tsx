import { useEffect, useState } from 'react'
import { IPC } from '@shared/ipc'
import { usePhoneChannel } from '../phone/usePhoneChannel'
import { NavLink, useNavigate } from 'react-router-dom'
import type { ConversationMode } from '@shared/types'
import { useChatStore } from '../features/chat/store'
import { StoryCard } from '../features/story/StoryCard'
import { visibleDesktopSessions } from '../features/story/sessionFilter'
import { useStoryStore } from '../features/story/store'
import { usePromptLibrary } from '../features/settings/usePromptLibrary'
import { WorkspaceSection } from '../features/workspace/WorkspaceSection'
import { ImportDialog } from '../features/transfer/ImportDialog'
import { useWorkspaces } from '../features/workspace/useWorkspaces'
import { SidebarDivider } from './SidebarDivider'
import { useSplitPane } from './useSplitPane'

export function Sidebar({ onClose }: { onClose?: (after?: () => void) => void }) {
  const navigate = useNavigate()
  const importChannel = usePhoneChannel(IPC.transferPickImport)
  const sessions = useChatStore((s) => s.sessions)
  const activeId = useChatStore((s) => s.activeId)
  const select = useChatStore((s) => s.select)
  const createSession = useChatStore((s) => s.createSession)
  const removeSession = useChatStore((s) => s.removeSession)
  const { catalog } = useWorkspaces()

  /**
   * P6 G2：当前上下文模式 —— 有活动会话看会话，否则看草稿（草稿模式的真源在 store）。
   *
   * 侧栏据此决定工不工作区段：Chat 模式不碰文件，工作区与它无关，
   * 留一块空白段只会让人以为加载失败，所以直接不渲染。
   */
  const activeMode: ConversationMode = useChatStore(
    (s) => (s.activeId ? s.sessions.find((x) => x.id === s.activeId)?.mode : null) ?? s.draftMode
  )

  // 活动工作区决定新会话落在哪；侧栏显示它，用户才知道「新建对话」会去哪
  const activeWorkspace =
    catalog.workspaces.find((item) => item.id === catalog.activeWorkspaceId) ?? null

  /** 「最近」列表按当前活动工作区过滤，并显式排除故事会话（J-09 / A-12）。 */
  const visibleSessions = visibleDesktopSessions(sessions, activeWorkspace?.id ?? null)

  // P7：故事分区。stories 来自主进程，卡片只按 storyId 组织（不读会话的域）。
  const stories = useStoryStore((s) => s.stories)
  const currentStoryId = useStoryStore((s) => s.currentStoryId)
  const refreshStories = useStoryStore((s) => s.refreshStories)
  const openStory = useStoryStore((s) => s.openStory)
  const { library } = usePromptLibrary()
  const [importOpen, setImportOpen] = useState(false)
  const split = useSplitPane()

  useEffect(() => {
    void refreshStories()
  }, [refreshStories])

  const handleSelect = (id: string): void => {
    select(id)
    if (onClose) onClose()
    else navigate('/chat')
  }

  const handleCreate = (): void => {
    void createSession({ workspaceId: activeWorkspace?.id ?? null })
    if (onClose) onClose()
    else navigate('/chat')
  }

  return (
    <aside id="chat-sidebar" className="sidebar" data-ui-region="A 会话侧栏" aria-label="会话列表">
      {onClose && <button className="phone-drawer-close" type="button" aria-label="关闭会话列表"
        data-ui-target="关闭会话列表" onClick={() => onClose()}>×</button>}
      {/* 侧栏顶部不再放品牌头像（用户 2026-11-02 指令：删掉）。
          头像只用消息列表里的那一处，避免同一枚素材在窄侧栏里被压成 34px 糊成色块。 */}
      <div className="sidebar__brand">
        <div className="brand-text">
          <strong>Nahida Chat</strong>
          <span>本地优先的 AI 对话</span>
        </div>
      </div>

      <button className="sidebar__new" data-ui-target="新建对话" onClick={handleCreate}>
        新建对话
      </button>

      {/* 工作区是 Agent 模式的专属概念（P6 G2）：Chat 模式下整段不渲染 */}
      {activeMode === 'agent' && <WorkspaceSection />}

      <div className="sidebar__split" ref={split.containerRef} style={split.style}>
        <section className="sidebar__pane sidebar__pane--recent" id="sidebar-recent-pane" aria-label="最近对话">
          <div className="sidebar__section-title sidebar__section-title--inset">
            最近
            {activeMode === 'agent' && activeWorkspace && (
              <span className="sidebar__section-scope">{activeWorkspace.name}</span>
            )}
          </div>
          <nav className="session-list" data-ui-target="会话列表">
            {visibleSessions.length === 0 && <p className="session-list__empty">还没有对话</p>}
            {visibleSessions.map((session) => (
              <div
                key={session.id}
                className={'session-item sel-frame--stitch' + (session.id === activeId ? ' is-active' : '')}
              >
                <button className="session-item__main" onClick={() => handleSelect(session.id)} title={session.title}>
                  <span className="session-item__title">{session.title}</span>
                  <span className="session-item__meta">{session.messages.length} 条</span>
                </button>
                <button
                  className="session-item__delete"
                  aria-label="删除对话"
                  onClick={() => void removeSession(session.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </nav>
        </section>
        <SidebarDivider {...split.dividerProps} />
        <section className="sidebar__pane sidebar__pane--stories" id="sidebar-stories-pane" aria-label="故事">
          <div className="sidebar__section-title sidebar__section-title--inset" data-ui-region="B 故事分区">
            故事
          </div>
          <div className="story-list" data-ui-target="故事列表">
            {stories.length === 0 && <p className="session-list__empty">还没有故事区</p>}
            {stories.map((story) => (
              <StoryCard
                key={story.storyId}
                story={story}
                active={story.storyId === currentStoryId}
                characterName={
                  library?.characters.find((item) => item.id === story.characterId)?.name ?? story.characterId
                }
                onOpen={(storyId) => {
                  void openStory(storyId)
                  if (onClose) onClose()
                  else navigate('/chat')
                }}
              />
            ))}
          </div>
        </section>
      </div>

      <div className="sidebar__ornament" aria-hidden="true" />
      <div className="sidebar__footer" data-ui-target="设置入口">
        {split.error && <p role="alert">分栏比例保存失败：{split.error}</p>}
        <button type="button" data-ui-target="导入对话" disabled={importChannel.disabled} title={importChannel.title} onClick={() => setImportOpen(true)}>导入对话</button>
        <NavLink
          to="/settings/models"
          onClick={onClose ? (event) => { event.preventDefault(); onClose(() => navigate('/settings/models')) } : undefined}
          className={({ isActive }) =>
            'settings-entry sel-frame--stitch' + (isActive ? ' is-active' : '')
          }
        >
          <span className="settings-entry__icon">⚙</span>
          <span>设置</span>
        </NavLink>
      </div>
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
    </aside>
  )
}
