/**
 * IPC 频道常量。主进程注册 handler、预加载订阅事件都用这里的键，
 * 禁止在业务代码里手写字符串频道名。
 */
export const IPC = {
  phoneStatus: 'phone:status',
  phoneControl: 'phone:control',
  appInfo: 'app:info',
  transferPickImport: 'transfer:pick-import',
  transferImport: 'transfer:import',
  transferExport: 'transfer:export',

  settingsGet: 'settings:get',
  settingsSave: 'settings:save',

  modelProfileList: 'model-profile:list',
  modelProfileSave: 'model-profile:save',
  modelProfileDelete: 'model-profile:delete',
  modelProfileSetDefault: 'model-profile:set-default',
  modelProfileTest: 'model-profile:test',
  modelDiscover: 'model-profile:discover',

  promptLibrary: 'prompt:library',
  promptOpen: 'prompt:open',
  promptOpenUserRoot: 'prompt:open-user-root',
  promptOpenCharacter: 'prompt:open-character',

  toolList: 'tool:list',
  toolRespond: 'tool:respond',

  workspaceList: 'workspace:list',
  workspaceSave: 'workspace:save',
  workspaceDelete: 'workspace:delete',
  workspaceSetActive: 'workspace:set-active',
  workspacePickDir: 'workspace:pick-directory',
  workspaceOpen: 'workspace:open',

  memoryStatus: 'memory:status',
  memoryList: 'memory:list',
  memorySave: 'memory:save',
  memoryDelete: 'memory:delete',
  memoryClear: 'memory:clear',
  memoryRecall: 'memory:recall',
  memoryOpenModel: 'memory:open-model',
  memoryUsers: 'memory:users',
  memoryUserDetail: 'memory:user-detail',
  memoryUserEntries: 'memory:user-entries',
  memoryDeleteUser: 'memory:delete-user',
  memoryDeletePersona: 'memory:delete-persona',
  memoryOpenDir: 'memory:open-dir',
  memoryDownloadModel: 'memory:download-model',
  memoryModelProgress: 'memory:model-progress',

  // 对话摘要（窗口外对话的滚动压缩）。与上面的 memory:* 是两套：那个是 RAG 事实库
  // 显示层正则（P3）：只读 ST 的 regex_scripts 清单。渲染层拿它做「显示层」，绝不参与请求组装。
  regexListScripts: 'regex:list-scripts',
  regexScriptsState: 'regex:scripts-state',

  summaryStatus: 'summary:status',
  summaryRetry: 'summary:retry',
  summaryForget: 'summary:forget',
  summaryClear: 'summary:clear',

  // P7：清空全部数据（本任务唯一不可逆的功能入口）。
  // 🔴 三个通道分工：preview 只列清单（不生成码）／captcha 生成一次性 8 位 hex／
  //    execute 带码执行并在回复之后重启。码的真值只在主进程（见 ipc/wipe.ts）。
  wipePreview: 'wipe:preview',
  wipeCaptcha: 'wipe:captcha',
  wipeExecute: 'wipe:execute',

  chatList: 'chat:list',
  chatCreate: 'chat:create',
  chatUpdate: 'chat:update',
  chatDelete: 'chat:delete',
  chatSend: 'chat:send',
  chatQueueMessage: 'chat:queue-message',
  chatRequestReply: 'chat:request-reply',
  chatNarrate: 'chat:narrate',
  chatStop: 'chat:stop',
  /** 重跑刚才那一轮（复用失败那条回复的 id，不新增用户消息） */
  chatRetry: 'chat:retry',
  chatUpdateMessage: 'chat:update-message',
  chatResend: 'chat:resend',
  /** 删掉一条消息（失败/中断的气泡可以清掉） */
  chatDeleteMessage: 'chat:delete-message',

  chatDelta: 'chat:delta',
  /** main → renderer：思考增量（与正文严格分开，渲染层折进可收起的块） */
  chatReasoning: 'chat:reasoning',
  chatTool: 'chat:tool',
  chatApproval: 'chat:approval',
  chatDone: 'chat:done',
  chatError: 'chat:error',

  // QQ 接入（P4）：宿主状态 / 进程 / 设置 / 最近事件
  // P6：绑定表下线（3 个绑定通道已删除），授权改由下面的 channels:* 承担
  qqStatus: 'qq:status',
  qqProcesses: 'qq:processes',
  qqLoad: 'qq:load',
  qqUnload: 'qq:unload',
  qqRestart: 'qq:restart',
  qqSettingsGet: 'qq:settings',
  qqSettingsSave: 'qq:settings-save',
  qqLogs: 'qq:logs',
  /** 主进程 → 渲染层：最近事件推送（渲染层订阅，不发请求） */
  qqEvent: 'qq:event',

  // 渠道授权（P6 → P9-R3 v2：按「人」授权）。真源 userData/channels/access.json
  channelsConfig: 'channels:config',
  channelsGates: 'channels:gates',
  channelsAccount: 'channels:account',
  channelsRemoveAccount: 'channels:remove-account',
  channelsGroup: 'channels:group',
  channelsRemoveGroup: 'channels:remove-group',
  channelsUin: 'channels:uin',
  channelsSessions: 'channels:sessions',
  channelsStatus: 'channels:status',

  // 旁听库（P8）：只增不清的群语料。**没有** delete / clear 通道，这是设计不是遗漏
  observeStatus: 'observe:status',
  observeConversations: 'observe:conversations',
  observeTail: 'observe:tail',
  observeOpenDir: 'observe:open-dir',

  // 故事区（P4 / M14 允许新开通道）：建区 / 列区 / 读区 / 删区
  storyRecallStatus: 'story:recall-status',
  storyBackfillEmbeddings: 'story:backfill-embeddings',
  storyRebuildArchive: 'story:rebuild-archive',
  storyEmbeddingProgress: 'story:embedding-progress',
  storyList: 'story:list',
  storyCreate: 'story:create',
  storyGet: 'story:get',
  storyDelete: 'story:delete',
  // 故事分支（P6 / M08）：读树 / 派生 / 切换 / 删分支
  storyBranches: 'story:branches',
  storyDerive: 'story:derive',
  storySwitch: 'story:switch',
  storyBranchDelete: 'story:branch-delete',
  // P7：会话视口 / 全文检索 / meta 与画像 / 目录选择
  storySession: 'story:session',
  storySearch: 'story:search',
  storyUpdateMeta: 'story:update-meta',
  storyProfileGet: 'story:profile-get',
  storyProfileSave: 'story:profile-save',
  storyPickWorldbookDir: 'story:pick-worldbook-dir',
  // P8：故事区长期记忆（针对**该故事自己的库**，不是全局 memoryService）
  storyMemoryList: 'story:memory-list',
  storyMemoryDelete: 'story:memory-delete',
  storyMemoryClear: 'story:memory-clear',

  // 世界书编写器（P9 / M26）：列目录 / 列条目 / 增删改 / 新建 / 选目录 / 选文件
  // 🔴 只写 worldbook/ 目录内的 .md（原子写 + .bak + 路径守卫），见 main/features/worldbook/editor.ts
  worldbookKnownDirs: 'worldbook:known-dirs',
  worldbookList: 'worldbook:list',
  worldbookAdd: 'worldbook:add',
  worldbookUpdate: 'worldbook:update',
  worldbookRemove: 'worldbook:remove',
  worldbookCreate: 'worldbook:create',
  worldbookPickDir: 'worldbook:pick-dir',
  worldbookPickFile: 'worldbook:pick-file',
  worldbookDuplicates: 'worldbook:duplicates'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
