# UI_MAP 人工段落（真源）

> `pnpm ui:map` 会读取本文件，把下面三段合并进自动生成的 `UI_MAP.md`。
> 改需求对照 / 变更记录 / 已知约束时改这里，不要手改生成结果。

## 需求 → 位置 → 代码

### 摘要健壮性（P4.8）

- 设置 → 长期记忆 → 对话摘要操作新增「重试当前会话摘要」；解除当前会话/人设退避并尝试压缩，保留旧摘要，不生成聊天消息。
- 定位视图 `settings-summary-retry` 专门下滚展示完整按钮；`settings-memory` 保留模型选择器视图。代码为 MemorySection.tsx → summary.retry → chatService.retrySummary → SummaryService.schedule。

### 手机功能面（P4.5）

- 设置页 720px 断点补齐内容区单列、长路径换行、表格重排及 44px 触摸目标；手机连接页显示桌面管理能力的限制原因。保留 P4.6 模型名称行规则。
- 14 条暂缓通道统一从生成矩阵取理由，手机控件置灰；导入对话、工作区、提示词与世界书入口共用 usePhoneChannel。桌面导出仍走 preload，手机导出改为浏览器下载。
- 七条不可逆操作逐项复核；无产品入口的 memory.clear 另列不适用。六个现存入口在 desktop/http 两态真实点击原生确认取消全部通过，证明 renderer/API 边界零调用。
- 最终390×844的12设置分区横溢出/44px目标和定位图通过；手机四组合下载与桌面四组合保存导出通过，浅深26场景桌面统一输入对照全图差0。分批证据见 task-手机连接/baseline 的 p45-features、p45-ui-cancel、p45-export-verified、p45-a09-verified；真机H04/H05仍待本人。

### 手机模型名防挤压（P4.6，2026-12-01）

- 模型编辑区真实元素为 `.model-row__pick code`，并非档案卡 `.model-card__copy`。窄屏固定宽度元数据把旧名称挤到约11px，`overflow-wrap:anywhere`造成逐字折行。
- 720px断点内模型行允许换行，名称占首行并单行省略；元数据控件移到下行，桌面规则保持原样。
- 390×844真实HTTP/Chromium证据见任务 baseline/p46-c-editor.json 与 p46-c-editor-after.json；后图两种模型名均19.4375px单行高，父名称区242px。桌面settings-models定位图已重新生成并通过P4.9。

### 侧栏分栏（P4.3，2026-12-01修复复验）

- 共享侧栏两pane、separator定位标注；四完整行下限按实际行底边测量。装饰节点保留并绝对定位退出flex，列表位于装饰上层。
- 默认/两端桌面4/4/6行；手机真实触摸、同源配对、两端落盘与新窗口恢复通过。
- 原聊天/故事严格正文AA/AB/BB全0；红线main.left=246、原始掩膜和零容差不变。完整矩阵另有empty/agent微小残差与夜间设置主题等待超时，A07暂未闭合；A08全链/48图通过。详见task-手机连接/PHASE-4.3-完成报告.md §14。

### 手机连接地址语义（P4.4，2026-11-29）

- `settings-phone-address` 为桌面开启态：元素18「手机地址区」(x395/y286/720×333)，元素27「本机自测行」(x416/y530/678×68)，元素28自测地址、29复制。真实尺寸见坐标JSON；地址主列表仅局域网，自测行12px次要色（主列表14px）。
- `PhoneSection.tsx` 消费 `PhoneStatus.urls/localUrl`；空局域网列表仍保留自测行及复制。真实隔离preload/HTTP/剪贴板与空态网格证据：`task-手机连接/baseline/p44-card.json`。
- P4.4 A-01～A-04已过；A-05因并行侧栏改动引发JSDOM ResizeObserver缺失及验证期源码漂移保持未通过，原始退出码保留。历史视图沿用原坐标，未重新声称其他视图新鲜度。

### 手机设置分区导航（P4.2，2026-11-29；验收暂停）

- 实际HTTP/shim手机图与坐标：[PHONE_SETTINGS_MAP.md](./PHONE_SETTINGS_MAP.md)。390×844图顶端C区是横向分区条，模型配置首项约x12/y8/76×44；横滚后可达全部12项。对应SettingsSectionBar.tsx、SettingsPage.tsx及global.css手机断点。
- 生产GridOverlay三张图与干净图、hash/controls/bounds及实际视口均已核对。docs/ui/phone-settings、phone-settings-390两轮尝试实际为888/882宽，不采作手机证据。
- 12项触摸/深链/断点通过；桌面深色AA/BB负控不稳定、完整build被既有host进程占用，故P4.2仍STOPPED_A04_A06；不把功能通过写成阶段验收。

### 手机连接卡片（P4.1，2026-11-29；A-06 暂停）

- 新视图 settings-phone：设置内容 B 区；元素5为开关（x416 y175），元素8为配对码（x416 y465），元素10为换码（x416 y550），元素11为设备区。settings-phone-lower 的元素12为三步引导（x395 y661）。坐标均为本轮关闭态 1280×860 CSS px；开启后地址行数会改变下方位置。
- 入口位于设置侧栏最末，导航需下滚；PhoneSection.tsx 消费现有 phone.status/control，未加通道或依赖。真实隔离配对、复制、换码、撤销及异常状态见 task-手机连接/baseline/p41-card.json；撤销先确认，换码会使所有既配对设备下线。
- 两张图均通过 P4.9。既有设置视图侧栏出现像素与几何差异，A-06 保持 FAIL，P4.1 尚未验收；不会用正文无变化替代全帧判据。H-10 的真机项目仍待人验。

### 手机窄屏骨架（手机连接 P4，2026-11-29）

- 手机图与精确 CSS px 定位表见 [PHONE_MAP.md](PHONE_MAP.md)，包含 390×844、320×568、会话、空态和抽屉的干净图/网格图及 SHA-256。手机元素编号按各图 DOM 独立计算，禁止套用桌面旧编号。
- 断点为 max-width:720px；打开会话列表/关闭会话列表控件由 `App.tsx`、`ChatPage.tsx`、`Sidebar.tsx` 和 `useMobileChatLayout.ts` 接线。抽屉使用原侧栏，返回先消费抽屉历史条目，背景 inert。
- 输入框、角色/模型/工作区/权限选择器在手机宽度换行并保持至少 44×44；消息区、长 URL、代码、表格限宽。安全区与 visualViewport 兜底仅在窄屏生效。
- 真机软键盘/地址栏/返回手势仍待 H-10；消息图片沿用既有 Markdown 净化契约，CSS-only 图片夹具不算端到端支持。功能面与设置页适配留待 P4.5。

### 摘要与渠道独立模型（桥接重构1 Q11，2026-11-28）

- `settings-memory` 元素5/6（G7–R9）为总结模型档案/总结模型；`MemorySection.tsx` 通过 `useModelProfiles` 获取当前目录，通过既有设置保存摘要字段。未选档案时禁用模型，档案失效时展示回退提示。
- `settings-channels-model` 元素13/14（G7–R9）为渠道模型档案/渠道模型；`ChannelsSection.tsx` 保存独立渠道字段，下一条入站消息更新会话，不影响摘要或桌面模型。
- 摘要增加两行使下方几何后移；事实记忆视口改为2060。渠道原权限视口保留，新添模型专图1640。两个新视图控件均加入 P4.9 完整边界断言。
- 只重拍这两页受影响视图，其他页面沿用；所有截图使用独立 userData，不修改用户真实配置。

### 密钥加密状态（桥接重构1 Q5，2026-11-26）

- `settings-models` I9–O10连接区显示系统密钥库可用、明文降级或原密钥解密失败提示；无新增可交互标注，元素6仍为模型编辑面板。
- `ModelSection.tsx`仅消费主进程keyStorage与档案apiKeyUnavailable状态，不接触Node或加密API；真实React DOM验证遮罩与警告，正常态定位图保留。
- 左侧档案说明已移除“以明文保存”的过时表述。

### 召回可观测（桥接重构1 Q4.5，2026-11-26）

- `settings-story-recall` 元素17内显示最近注入轮数、预算淘汰数与最多三条向量/关键词分量；未新增定位标记，整图仍26个元素。
- 空态截图保留真实“暂无记录”；有记录、零命中和三条分量由真实React DOM专项验证。仅重拍此图，保留另外42张。
- `rag/index.ts` 注入处记录进程内报告；`recallStatus.ts` 继续只打开隔离快照。

### 故事召回向量补齐（桥接重构1 Q4，2026-11-25）

- `settings-story-recall` 元素16「补算故事向量」（G8附近）；状态区展示待补轮数/分片与进度。运行时显示「停止故事向量补算」，并禁用重复启动按钮。
- `StoryRecallPanel.tsx` → preload → `story:backfill-embeddings`；事件只推送进度，开始/结束刷新快照统计。
- `embedPendings.ts` 每批16条、写前版本/NULL校验、逐批事务；状态读取仍由 `recallStatus.ts` 复制DB/WAL后查询。
- 只重拍故事召回这一视图；控件加入P4.9 required检查，JS DOM专项另验运行态进度/按钮。

### 预设折叠热修（桥接重构1 Q3.6，2026-11-25）

- 复用 `chat-options` / `chat-options-filled` 定位图；F9–N10 为两块折叠，按钮编号与Q3.5一致。
- 仅成功产出完整可用details/summary的预设优先；宿主HTML降级进入用户标签/内置兜底。原生details标题保持不变。
- 折叠正文纯文本换行显示，无删除线/强调/链接/代码块解析；无新增交互标记、无组件编号变化。

### 选项填入与内置折叠（桥接重构1 Q3.5，2026-11-25）

- `chat-options` / `chat-options-filled`：元素12/13/14（F6–N8）为三项原生按钮；元素21（G12–T12）为输入框。每项有独立定位标记，容器和两块折叠不加标记。
- `optionCards.ts`只解析实测options/option；`MessageList.tsx` → `ChatPage.tsx` → `Composer.tsx`复用textarea ref，仅填入、聚焦、光标到末尾，不调用发送。手打草稿替换前确认。
- `summary`、`comment`默认折叠为“剧情小总结”“小猫留言”；预设优先，用户标签其次，内置兜底最低。图中F9–N10可展开。
- 定位图使用隔离userData、真实story.create IPC及v2实测选项片段。Chromium空格键激活第二项后，对比会话快照、焦点和selection；P4.9两图均通过。不读写用户真实会话。


### 酒馆显示脚本与兜底折叠（桥接重构1 Q3，2026-11-25）

- `settings-bridge-lower` 图 G4–Q8「消息显示与折叠」：显示预设、脚本条数和读取错误；刷新按钮使已挂载气泡同步更新。
- 同区输入每行/逗号分隔的标签，最多20个；保存后全站显示生效。预设先执行，兜底仅处理余下成对标签，原稿和复制行为不变。
- 新折叠区未添加定位标注，既有卡片标注保留。重拍 `chat-story-drawer` 和三张 `settings-bridge*`，通过P4.9。负向夹具没有配置ST时，红色读取提示是预期状态；最终正向图显示q3-fixture和12条。另补 `chat-story-preset`：F3–H3/元素12是通过真实IPC渲染的think_nya折叠卡。
- 实现：`BridgeSection.tsx` → `useDisplayScripts.ts` / `ipc/regex.ts`；兜底装配 `display.ts` / `foldedTags.ts`。


### 分支面板与时间轴跳转（桥接重构1 Q2，2026-11-24）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 进入故事只显示「分支」把手，同一故事内保持手动状态 | `StoryDrawer` 的「打开分支抽屉」；本轮截图显式点击把手后拍展开态 | `features/story/store.ts` 的 openStory / closeStory / toggleDrawer |
| 点击绝对序号与摘要跳到消息，高亮约两秒 | `chat-story-drawer` 元素 **69–87（奇数）「跳到消息 1–10」**；最新第10条在图右下时间轴内 | `StoryDrawer.tsx` openHit → 既有 setFocus / MessageList |
| 目标已删或读取失败有灰字提示 | 抽屉中的临时状态行（仅错误时出现） | `StoryDrawer.tsx` jumpHint；跳转前读最新会话校验 id |

仅重拍分支面板，其余42张坐标和两种PNG哈希保持不变。新增10个跳转按钮，时间轴自身为+10；冻结地图总数86，本次95，整体净增9，差1属于本次独立播种的视图夹具差异，不用整体元素净增量代替新增控件逐项断言。每条由此分支按钮继续保留。

### 消息分页与渲染性能（桥接重构1 Q1，2026-11-24）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 默认最近10条，顶部按10条展开 | `chat-pagination` 元素 **11「加载更多消息」**（剩余112条）；`chat-pagination-expanded` 同名元素（剩余102条） | `features/chat/components/MessageList.tsx`：visible / loadMore / useLayoutEffect |
| 工具条保持完整会话绝对序号 | 两图分别从「消息操作113」和「消息操作103」开始；DOM尾条仍为「消息操作122」 | `MessageBubble` 的 absoluteIndex，不使用可见切片序号 |
| 单条流式更新只重画尾气泡 | 计数探针与几何实测见任务 `baseline/q1-pagination-evidence.json`；截图只证明控件外观与定位 | `MessageBubble = memo(...)` 与稳定回调转发 |

重拍全部9张既有 chat-*，新增2张分页顶部图，其他32张沿用旧坐标；`UI_MAP.md` 由脚本重生。新增视图除通用P4.9检查外，还强制断言消息数量、按钮文案及按钮处于真实滚动容器可见范围。样本使用隔离userData和真实chat.queueMessage IPC，不读写用户会话。


### 桥接上下文预算（SUP-05）

`settings-bridge-status` 的「桥接预算统计 / 桥接预算回落 / 桥接历史省略」定位到 `BridgeSection.tsx` 的运行状态区。只读展示本轮预算来源、总预算、含 ST 预留的已用量、ST 预留、省略历史条数；不增加设置写入入口。暂无预算轮次时显示占位而非假定容量。

### 对话导入与导出（SUP-04）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 设置中的导入与备份入口 | `settings-data`「设置页导入对话 / 设置页导出对话」 | `BackupPanel.tsx` |
| 文件预览、目标选择、角色匹配警告 | `settings-data-import`、`import-dialog`「导入预览 / 导入模式」 | `ImportDialog.tsx`、`ImportPreviewPanel.tsx` |
| 故事表单内预览与清除 | `story-import-dialog`「从对话导入 / 清空导入预览 / 开场文案」 | `NewStoryDialog.tsx` |
| 当前会话导出、格式与范围 | `export-dialog`「导出格式 / 导出范围」 | `ChatPage.tsx`、`ExportDialog.tsx` |

预览图用隔离夹具替代原生文件选择，仍走 Electron preload 与主进程真实解析。

### 故事召回面板与创建入口（2026-11-21，P4.9）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 独立故事召回参数与向量降级状态 | `settings-story-recall`「故事召回开关 / 轮数 / 预算 / 阈值 / 关键词权重 / 补查深度 / 保存故事召回设置」 | `StoryRecallPanel.tsx` → settings.save；story.recallStatus 只读临时 DB/WAL 副本 |
| 原有事实记忆展开可操作；摘要原样保留 | `settings-memory-facts`「检索参数 / 试召回输入 / 按人列表」；`settings-memory`「对话摘要参数」 | `MemorySection.tsx`，事实区默认折叠 |
| 主页面三模式，故事创建迁移，侧栏只列出/打开 | `chat-empty / chat-stories`「Chat / Agent / 故事 / 新建故事」 | `EmptyState.tsx / ChatPage.tsx / Sidebar.tsx` |
| 创建画像原文写入原有 profile.md | `new-story-dialog` 元素 17「故事画像输入」 | `NewStoryDialog.tsx` → `createStory / saveStoryProfile` |
| QQ 门槛即时保存，其他字段继续点保存 | `settings-qq-threshold` 元素 10「门槛组」 | `QqSection.tsx` → useQq.saveSettings，仅 commandThresholds |

定位图用隔离 `out-p49` 和临时 userData。运行 `env -u ELECTRON_RUN_AS_NODE pnpm ui:map --only=chat-empty,chat-stories,new-story-dialog,settings-memory,settings-story-recall,settings-memory-facts,settings-qq-threshold --build=out-p49 --verify-p49`，验证目标可见、视口边界、PNG 哈希和 DPI 尺寸。全局 verify-map.cjs 本机缺失，等价检查内置于生成器；保留的旧视图单独标记。

### 对话预发送（2026-11-21）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 每会话预发送开关，重启保留 | `chat-dialogue` 元素 **31「预发送开关」** | `features/chat/components/Composer.tsx` → `ChatPage.tsx` → `chatService.updateSession` |
| 独立请求回复；保留草稿，双击只生成一次 | 元素 **32「请求回复」**；同排位于开关右侧 | `features/chat/store.ts` → `chat.requestReply` → `chatService.begin` |
| Enter / 发送只追加，旁白沿用选择 | 元素 **33「对话旁白切换」/ 34「输入框」** | `Composer.tsx` → `queueMessage` / `narrate` |

只重拍此视图，使用隔离 `out-sup02` 与临时 userData。运行 `pnpm ui:map --only=chat-dialogue --build=out-sup02 --verify-presend` 验证 Enter 入队、请求、草稿、生成禁用、空队列与定位图 SHA/边界。QQ 会话隐藏该模式并在主进程拒绝新 API。

### ST 桥接进程与日志（2026-11-21，P6）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 设置 ST 目录、桥接角色、端口与可选 Node 路径 | `settings-bridge` 元素 **5 / 6 / 7 / 8**（桥接角色 `G9–R9`） | `features/settings/sections/BridgeSection.tsx` |
| 打开 ST / 停止 ST / 打开日志 | `settings-bridge` 元素 **10 / 11 / 12** | `BridgeSection.tsx` → preload → `main/features/bridge/host.ts` |
| 查看角色卡、PID、端口、日志大小、运行时、预算统计及最近错误 | `settings-bridge-status` 元素 **16「桥接预算统计」/ 17「桥接状态」/ 18「桥接失败步骤」/ 19「桥接故事召回状态」/ 20「刷新桥接状态」**（三张 bridge 视图同为 20 元素） | `host.health()`、`character.ts`、`spawn.ts`、`logpipe.ts`、`bridge/budget.ts` |
| 修改最高权重规则（空默认、清空停用） | `settings-bridge-lower` 元素 **13「最高权重规则正文」/ 14「保存最高权重规则」/ 15「最高权重规则状态」** | `BridgeSection.tsx` → `bridge.override.get/save` → `override.ts`；`driver.ts` 每轮 SYSTEM / IN_CHAT / depth 0 注入 |

2026-11-21：仅重拍 `settings-bridge / settings-bridge-lower / settings-bridge-status` 三张受影响视图；记忆组件未改，沿用既有图。健康状态页显示连续恢复失败次数、中文失败步骤和只读召回联动，新增入口沿用 `story.recallStatus`；轮询不重复复制召回库。熔断红色告警和孤儿扫描失败的隔离夹具定位图见任务 `baseline/p6-circuit-ui/`，不代表真实故障现场。最近一轮落盘计数尚无只读契约，本轮保留缺口。全局 AGENTS.md 本机不存在；仓库 AGENTS.md 和写图文档脚本仍引用旧全局校验器，二者不在 P6 白名单，U-07/U-08 保持部分未闭合。

### 世界书条目搜索（2026-11-08）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 世界书编辑器条目区按标题搜索 | `worldbook-editor` → 元素 **15「世界书条目搜索」**（`C5–J5`） | `features/worldbook/WorldbookEditorDialog.tsx` |
| 按触发词搜索（大小写无关） | 同上；输入后条目列表即时过滤 | `features/worldbook/filter.ts`（`filterWorldbookEntries`） |
| 无命中 / 清空搜索 | 同上；无命中显示空态，框右侧「×」清空 | `WorldbookEditorDialog.tsx` |

### 对话摘要参数（2026-11-12）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 长期记忆页顶部新增「对话摘要（窗口外的对话）」分区 | `settings-memory` → 元素 **4「对话摘要参数」**（`C8–R16`） | `features/settings/sections/MemorySection.tsx` |
| 总开关 / 触发条数 / 保留窗口 / 四段字符上限 | 同上；6 个数字框 + 1 个开关 | `MemorySection.tsx`、`shared/constants.ts`（`SUMMARY_*_RANGE`） |
| 摘要概况：已摘要会话 / 已压缩消息 / 最近更新 / 数据文件 / 最近错误 | 元素 **5「对话摘要状态」**（`C17–R21`） | `main/features/summary/service.ts`（`status()`）→ `summary:status` |
| 「刷新状态 / 忘掉当前会话的摘要 / 清空全部摘要」 | 元素 **6「对话摘要操作」**（`C21–R22`） | `summary:forget` / `summary:clear` |

### 故事旁白（2026-11-08）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 故事区输入框旁增加「对话 / 旁白」切换 | `chat-story-drawer` → `D15–E18`，元素 **41「对话旁白切换」** | `features/chat/components/Composer.tsx` |
| 选旁白后输入不经过 LLM、不显示用户头像 | 选「旁白」再发送；气泡不出现，旁白以居中文字进入消息区 | `Composer.tsx` → `features/chat/store.ts`（`narrate`） |
| 旁白居中显示为「旁白：xxxxx」 | `chat-story-drawer` → `F11–L12`，元素 **26「旁白 10」** | `features/chat/components/MessageList.tsx`（`message--narration`）、`styles/global.css` |
| 旁白持久化，下一次对话作为系统消息下发 | 无独立控件；发送一次普通对话后生效 | `shared/types.ts`（`MessageRole`）、`main/features/chat/chatService.ts`（`narrate` / `sessionHistoryToLlm`）、`shared/ipc.ts` / `preload/index.ts` |

### 角色切换（2026-11-12）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 对话页输入区工具条最左新增「角色选择」 | `chat-conversation` → 元素 **18「角色选择」**（`C21–E21`，95×28）；首页态是 `chat-empty` 元素 **10** | `features/chat/components/ComposerBar.tsx` |
| 点开列出提示词库里的全部角色，每个带 id；缺 `soul.md` 的置灰不可选 | 同上；菜单底部注明「切换后，新建对话也跟随这个角色」 | `ComposerBar.tsx`、`main/features/prompt/promptStore.ts`（`library()`） |
| 菜单内容来自提示词库、当前角色打勾（可核对的证据） | 新视图 **`chat-character-menu`**（展开态截图，第 5 张） | 同上 |
| 切换**当前对话**的角色，历史消息一个字不动 | 同上；写 `Session.characterId`，下一步请求就换人格 | `main/features/chat/chatService.ts`（`updateSession` + `promptStore.hasCharacter` 校验） |
| 切换后新建对话跟随（不再靠「新建对话」换角色） | 无独立控件 | `ChatPage.tsx`（`handlePickCharacter` → `settings.save({ defaultCharacterId })`） |
| 故事会话的角色归所属故事区，此处只读（悬停有说明） | `chat-story-drawer` 元素 **43「角色选择」**（置灰）；要改去 设置 → 故事区 | `ChatPage.tsx`（`characterLocked`） |

### 故事分支列表（2026-11-13）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 分支抽屉改成**扁平列表**（不再按父子缩进、不再有子节点缩进线） | `chat-story-drawer` → 区域 **F 分支列表**，元素 **29「分支 时钟之谜」** / **30「分支 雨夜的另一种选择」**（各 237×65） | `features/story/StoryDrawer.tsx`、`styles/global.css`（`.story-tree__origin`） |
| 每行三行字：标题 / 消息数·时间·当前 / 出处 | 同上；根分支显示「故事的第一条分支」，其余显示「从《某分支》第 N 条之后分出」 | `shared/story.ts`（`StoryForkOrigin`）、`main/features/story/branches.ts`（`list()`） |
| 删分支按钮（悬停行内出现，**当前分支也能删**；只剩一条时禁用） | 同上，行右侧 22×22，无 `data-ui-target`（所以不占元素编号） | `StoryDrawer.tsx`（`canRemove`）、`main/features/story/derive.ts`（`deleteBranch`） |
| 时间轴「由此分支」派生后，列表末尾多一行并自动激活 | 元素 **31–40** 为时间轴按钮；派生即最新一行 | `features/story/store.ts`（`deriveFrom`） |

### 设置页数字输入框（2026-11-14）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 数字框可以连续输入（以前打一位就得再点一次） | 全部设置分区里的数字框；`settings-memory` 的「对话摘要参数」/「检索参数」两处最典型 | `components/NumberField.tsx`、`components/numberFieldMath.ts` |
| 打字过程中不被钳、不被抢焦点、不做一键一存 | 同上；输入框显示的是你刚敲的值，失焦后才按上下限落一次 | `NumberField.tsx`（onChange 只 setDraft，onBlur/Enter 提交） |
| 低于下限 / 清空后失焦的处理 | 同上；低于下限落到下限，清空回退到清空前的值（不会变成 0） | `numberFieldMath.ts`（`clampNumber`） |

### 故事时间轴（上下文窗口）（2026-11-14）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 时间轴改成定高窗口，**默认停在最新一条**，向上滚看历史 | `chat-story-drawer` → 区域 **G 消息时间轴**（`966,362 287×321`）；标题右侧一行小字「共 N 条 · 停在最新」（悬停有完整说明） | `features/story/StoryDrawer.tsx`（`listRef` + 贴底 effect） |
| 想从刚发生的那句分出去：末条就在首屏 | 元素 **31–40「从此处分支出新剧情 1–10」**（y 347–655；第 1 条被滚出视口，符合「停在最新」） | 同上 → `store.deriveFrom` |
| 窗口定高、超出自滚（22 条时首屏是第 12–22 条） | 同上；`max-height: 44vh` + 内部滚动 | `styles/global.css`（`.story-timeline__list`） |

### 旁听群号一览（弹层）（2026-11-14）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 群号不再平铺，面板只留一行概要 | `settings-channels-observe` → 元素 **20「旁听群号概要」**（`416,649 678×89`） | `sections/ObservePanel.tsx` |
| 入口按钮（没有记录时禁用） | 元素 **21「打开群号一览」**（`416,703 151×36`） | 同上 |
| 弹层：群号表 + 搜索（命中计数 / 清空 / Esc 关闭） | 新视图 **`settings-channels-observe-groups`** → 元素 **23「旁听群号搜索」**、**24「清空群号搜索」**、**25「旁听群号表」** | `sections/ObserveGroupsDialog.tsx`、`settings/observeFilter.ts` |

### 失败的一轮：原因 + 重试（2026-11-14）

| 需求 | 图上位置 | 代码 |
| --- | --- | --- |
| 请求失败后气泡**不许**停在三个点的转圈上 | `chat-failed-turn` → 元素 **10「AI 气泡 2」**（`358,196 100×44`）；气泡里写的是主进程真正抛出来的 `fetch failed` | `features/chat/bubble.ts`（`bubbleViewOf`）→ `MessageList.tsx` |
| 给重试键（只给最后一轮） | 元素 **12「重试这一轮 2」**（`358,248 86×29`，在「失败操作 2」行内） | `MessageList.tsx` → `store.retry` → `chat:retry` |
| 给删除键 | 元素 **13「删除这条 2」**（`454,248 74×29`） | 同上 → `store.removeMessage` → `chat:delete-message` |
| 不是最后一条时说明为什么不能重试 | 同一行显示「后面已经有新消息了，只能重试最后一轮」，只留「删除这条」 | `MessageList.tsx` |
| 重试复用那条回复、不重复用户原话 | 点重试后 user 气泡仍是 1 个、消息总数仍是 2 条 | `main/features/chat/chatService.ts`（`restartTurn`） |
## 变更记录

### 修订 35（2026-11-24）· Q2 分支时间轴

分支抽屉默认收起；时间轴序号与摘要变为带可定位标注的按钮，复用既有焦点通道。截图夹具显式打开抽屉，新增第10条跳转/由此分支控件的可见性与边界自检。只重拍 chat-story-drawer。

### 修订 34（2026-11-24）· 新增内置角色 ST

- 新增内置空角色卡 `ST`（人格由 SillyTavern 角色卡承载），角色区从三张卡变成四张卡。
- 仅重拍 `settings-prompts-roles`：元素 **6 添加自定义角色**（414,221），**7 角色列表**（414,247，682×481）；四张卡的来源 **8/11/14/17**、描述 **9/12/15/18**、文件 **10/13/16/19**。
- 编号后移：世界书入口 **17 → 20**，编辑器 / 选择目录 / 新建 **18/19/20 → 21/22/23**；本视图元素总数 23。
- `settings-prompts-files` 展开的是第一张卡（dania），排序未变，未重拍；其余 40 张沿用既有地图。
- 注：本地工作区另有一个未跟踪角色 `[NSFW]suqingyan`，它同样计入内置层并影响本视图编号；干净 clone 上只有三张卡时，世界书入口回到 17。

### 修订 33（2026-11-22）· SUP-03 角色卡描述与文件折叠

- 角色根目录新增 `description.md`，仅供卡片展示；缺失时显示带角色 id 的占位提示，描述不进入任何模式的提示词。
- 文件清单默认收起，summary 保留「文件 7 个」及红色缺失计数；新增 `settings-prompts-files` 以真实点击展开第一张卡，原 7 项保留。
- 三张 prompts 图重拍；角色区按 1280×860 内容尺寸实测后设 `scrollY: 374`（收起态受页面最大滚动量钳制）。独立审计覆盖 PNG 哈希、绿色元素框/紫色区域标记、角色控件边界与编号。
- `settings-prompts-roles`：元素 **6 添加自定义角色**（414,306），**7 角色列表**（414,332，682×362）；来源 **8/11/14**，描述 **9/12/15**，文件 **10/13/16**；世界书入口 **17**，编辑器/选择目录/新建 **18/19/20**。坐标单位为 CSS px，PNG 随设备比例为 1666×1120。

### 修订 32（2026-11-20）· P4.5 桥接角色通用化

- 仅重拍 `settings-bridge`：新增元素 **6「桥接角色」**（416,517，678×36；`G9–R9`），新用户留空；运行期间与目录等配置一起置灰，停止后恢复编辑。
- 角色名随「打开 ST」传入并持久化；不再检查角色卡正文、世界书条目数或字节数。设置页移除单角色调试建议与过期阶段说明。
- 本视图端口 / Node / 单轮上限为元素 **7 / 8 / 9**，三个进程按钮为 **10 / 11 / 12**。其余三十张视图沿用历史截图及坐标，`settings-bridge-lower/status` 的旧编号仅对应各自旧图。
- 切卡会硬失败并提示切回目标角色；真实 ST 与真实模型的 H-23 仍由人工确认。

### 修订 31（2026-11-19）· M27 提示词资产分家

- 提示词库增加「添加自定义角色」与「内置 / 自定义」来源徽标，角色目录按钮打开用户层，避免空目录覆盖内置。
- `settings-prompts` 保留注入顺序与入口；新增 `settings-prompts-roles` 展示完整角色区。`--verify-prompt-roots` 仅在隔离 userData 播种 test-a，通过真实 renderer → preload → IPC 捕获打开目录，并核对两种来源徽标。
- 用户路径由主进程返回；shared 逐文件兜底，角色同 id 整体覆盖。内置世界书可读，保存由主进程只读守卫拦截。
- 当前定位（SUP-03 重拍后）：`settings-prompts-roles` 元素 **6 添加自定义角色**（414,306），来源 **8/11/14**，描述 **9/12/15**，文件 **10/13/16**（三卡均在视口）；世界书入口 **17**，编辑器/选择目录/新建 **18/19/20**。区域与编号由脚本生成，不手填生成表。


### 修订 30（2026-11-18）· P3 角色卡检测与最高权重规则

仅更新 settings-bridge、settings-bridge-lower、settings-bridge-status：手动导卡/导卡世界书与 ST 运行预算指引；多行规则输入、保存和启用状态；角色卡名称/avatar/完整性警告。控件顺延为 11–15；其余视图沿用既有地图。P3.5/P4 未施工。

### 修订 29（2026-11-14）· 失败的一轮：写明原因 + 可重试

- **报障**：某些调用出错之后，那条回复会卡在「头像 + 三个点」上——不美观，也没有重试键，
  用户只能再发一条消息把它顶下去。
- **根因有两处，缺一不可**：
  1. 界面：`MessageList` 原来只有 `message.content ? 正文 : 三个点` 这一条判据，
     `status === 'error'` 也走「三个点」那一支 —— 于是失败的样子和「正在生成」一模一样；
  2. 数据：失败原因只发一次 `chat:error` 广播，**不落盘**，关掉顶部错误条或重启就查不到为什么没回。
- **现在**：助手气泡的形态由纯函数 `bubbleViewOf` 决定（text / typing / failed）；
  失败气泡里写原因（`message.error`，跟着消息落盘），下面给「重试这一轮」「删除这条」。
  只有最后一轮能重试（中间那条重跑会截断后面的上下文），翻篇的那些只留删除。
- **重试的语义**是「重跑这一轮」而不是「再发一次话」：复用那条回复的 id，清空正文/思考/工具记录后重跑，
  **不新增用户消息**（否则历史里会有两句一样的原话，侧栏条数也虚增）。
- **另外两种看起来一样的状态也收进同一套**：点了停止（done + 空正文）、应用被关掉/崩掉
  （盘里留着 `streaming` 的半截回复）。后者在**读盘时**统一改成失败态并注明「上次生成没有跑完」，
  半截正文保留 —— 不改的话它会永远转圈，而且 `isReadableMessage` 会把它判成不可读，进不了摘要。
- **新增一张视图** `chat-failed-turn`（共 27 张），用**真失败**播种：把这条会话指到一个连不上的
  本地地址（`127.0.0.1:9`）发一句，主进程走真实的 catch 分支，图上的原因就是真跑出来的那句 `fetch failed`。
  播完会把那条死地址档案删掉，否则 `settings-models` 会多一行、元素编号整体后移。
- **元素编号**：本视图内失败气泡自带 4 个目标（AI 气泡 2 / 失败操作 2 / 重试这一轮 2 / 删除这条 2），
  输入区因此从 12 后移到 **14**。其它视图没有失败消息，编号不变。
- **验证**：`pnpm test:chat-failed`（60 条：纯规则 14、主进程真跑一轮 14、删除 5、读盘收敛 5、三端接线 15、reducer 7）
  与 `pnpm test:chat-failed:e2e`（8 条，真窗口点按钮：不转圈、原因可见、两个键在、点重试真的重跑、不重复用户原话、
  真失败也进同一态、点删除只删那一条、测试档案已清理）。
### 修订 28（2026-11-14）· 故事时间轴改上下文窗口 + 旁听群号收进弹层

- **时间轴默认贴底**：本来是 1~N 从上往下铺满抽屉，而用户要分的通常是最后一条，每次都得先把抽屉滚到底。
  现在时间轴是定高窗口（`max-height: 44vh`，内部滚动），打开 / 切分支 / 新消息后自动贴到最新一条，向上滚看历史。
  抽屉里分支列表也封顶（168px）自滚，免得分支一多就把时间轴顶出屏幕。
- **旁听群号收起**：原来在渠道控制台里一张表平铺所有「账号 × 会话」，旁听过几十个群之后整页都是数字。
  现在面板只留「X 个群 · Y 个私聊 · 合计 N 条会话记录 · 约 M 行语料」+ 一个「群号一览（可搜索）」按钮；
  明细进弹层：按群号 / 群名 / 账号搜索（空格多词 AND，`群聊`/`私聊` 也能当关键词），命中行可直接「看最近」。
  Esc / 点遮罩关闭；只读，仍然没有任何删除入口（旁听库只增不清）。
- **抽屉不再整页滚**：`.story-drawer` 改成 `overflow: hidden`，分支列表封顶 132px 自滚、时间轴 `flex:1` 吃剩余高度自滚。
  不改这一步的话，时间轴贴底只能贴到「抽屉底部之外」，最后几条照样被输入区挡住（本轮实测撞到过）。
  抽屉去掉滚动条后内容宽 277→**287**，区域 F 高 155、区域 G `966,362 287×321`。
- **元素编号变化**：`settings-channels-observe` 去掉「旁听会话表」、加上「旁听群号概要」「打开群号一览」
  → 后续元素后移（旁听操作 18→**22**；同视图另有并行改动新增了「机器人号（自动）」「已记录的机器人号」两个元素，
  所以 4–18 整体 +2）；`chat-story-drawer` 编号不变（时间轴头部那行小字不带 `data-ui-target`）。
- **新增一张视图** `settings-channels-observe-groups`（弹层，共 26 张）。出图脚本顺带补了旁听样本播种：
  按真源 `observe/qq/<uin>/<chatType>/<chatId>.jsonl` 造几行，否则弹层入口是禁用的，图上只能是一句「还没有任何旁听记录」。
- **顺带修掉一个出图假成功**：`view.click` 原来只要元素存在就点，而按钮在数据没拉回来时是 `disabled`，
  点了是静默无效 —— 图会拍成「弹层没打开」，脚本却以为成功（本轮实测撞到过）。现在会等到可用再点。
- **验证**：`pnpm test:story-timeline:e2e`（真窗口、22 条消息：窗口能滚、打开即在底部、首屏第 12 条起、末条可见、可滚回第 1 条）
  与 `pnpm test:observe-groups`（14 条：匹配口径 + 面板不再平铺 + 只读无删除入口）。

### 修订 27（2026-11-14）· 设置页数字框改成「失焦提交」

- **两个报障一起修**：①点进去只能打一个字符，得再点一次才能打下一位；②输入小于下限被立刻改写，想打两位数打不进去。
- **根因**：数字框是受控的，而且**每敲一键就 onCommit** → 主进程归一化 → 回写设置 → value 被换成钳过的值；
  同时存盘期间 `disabled={saving}` 会把焦点直接踢掉（这就是「得再点一次」的真身）。
- **改法**：新建 `components/NumberField.tsx` 统一接管 17 个数字框（9 摘要/记忆 + 5 QQ + 1 模型 + 2 世界书）：
  打字只改本地草稿，**失焦或回车**才提交一次并按 min/max 钳；Esc 放弃；存盘期间不禁用；
  外部值只在「没在编辑」时同步进来。纯函数拆到 `numberFieldMath.ts`，能被 node 直接测。
- **图上零变化**：4 张相关视图（`settings-memory` / `settings-qq` / `settings-models` / `worldbook-editor`）
  重拍后**区域与元素坐标逐字段相同**，编号没有位移；JSON 里只有 `pngSha256` 变了（重拍必然换字节）。
  这几张就是按「只截改动部分」的规则挑的，没有全量重拍。
- **验证**：`pnpm test:number-field`（20 条：纯函数 + 「不许再有裸 type=number」「数字框不许在存盘期间禁用」等结构守卫）
  与 `pnpm test:number-field:e2e`（真窗口 focus → 打 1/10/100 → 失焦，6 条全过）。

### 修订 26（2026-11-13）· 故事分支改独立 + 出图只截改动部分

- **分支不再依赖上级**：`branches.json` 从树改成**扁平列表**（version 2）。节点上不再有
  `parentBranchId / parentMessageId / parentMessageIndex`，只留两张快照：
  `forkedFrom`（给人看的一行出处）与 `memoryBounds`（记忆可见范围）。
  老文件读到自动迁移，迁移前后召回结果逐字一致（`test:story-branch` 的 A-03b / A-03c 盯着）。
- **删分支只剩两条拒绝**：分支不存在、以及「最后一条不能删」。删当前分支被允许，活跃指针交给最近活动的那条；
  「先处理子分支」那道拒绝已删除 —— 分支之间本来就没有父子关系。
- **图上变化（只影响 `chat-story-drawer`）**：区域 F 由「分支树」改名 **F 分支列表**；
  每行 48→**65** 高（多一行出处小字），元素 29 / 30 宽度 237 不变；**元素编号没有位移**
  （删按钮不带 `data-ui-target`、且悬停才出现，覆盖层数不到它）。
- **顺带修掉出图脚本的一个漂移源**：`seedChat` 原来每个视图都往同一条会话追加两条，
  于是第 2 个 seedChat 视图起对话变 8 条、第 3 个 12 条，所有对话截图的内容与编号跟着漂。
  现在会话非空即跳过播种（幂等），对话视图稳定在 4 条。
- **新规则：截图只截改动部分**。裸跑 `pnpm ui:map` 会被拒绝（退出码 6）并列出视图名；
  必须 `--only=<视图>`（坐标表与上一份合并，UI_MAP.md 仍完整）或 `--all`（公共样式/侧栏/主题这类全局改动）。

### 修订 25（2026-11-12）· 对话页角色切换

- **输入区工具条从 3 个选择器变 4 个**：最左新增「角色选择」（名字首字头像 + 角色名 + 箭头）。
  打开的是提示词库清单，不是设置页；缺 `soul.md` 的角色列出来但置灰，避免「清单里莫名少一个」。
- **元素编号变化（只影响带输入区的视图）**：
  `chat-conversation` 模型选择 16→**19**、工作区 17→**20**、权限 18→**21**，角色选择占用 **18**；
  `chat-stories` 19–22、`new-story-dialog` 25–28、`chat-story-drawer` 43–46 同构后移；
  `chat-empty` 10–13、`chat-agent` / `chat-agent-gated` 12–15。`settings-*` 不受影响。
- **行为**：切换同时写「会话」和「新对话默认」两处 —— 否则新建对话又换回默认角色，
  等于把「靠新建对话换角色」换个方式留着。故事会话例外（角色属故事区，见上表）。
- **静默降级被堵住**：主进程 `updateSession` 现在校验提示词库里真有这个目录，
  拼错/角色被删会直接报错，而不是让 `compose()` 悄悄跳过人格那几段。
- **新增一张视图** `chat-character-menu`（对话中 + 菜单展开，24 张图）：否则只能证明"有那个按钮"，
  证明不了菜单里列的是**提示词库里的角色**、当前那个打了勾。
- **测试**：`scripts/test/character-switch.test.mjs`（25 项）已接入 `pnpm test` 链尾。

### 修订 24（2026-11-12）· 思考过程折叠块

- **AI 气泡上方新增「思考」折叠块**（`chat-conversation` 元素 **10「思考 2」**、**15「思考 4」**，145×20px）：
  折叠态显示「思考 + 已思考 · N 字 + ▸」，点开在气泡前展示全文（左侧强调线 + 浅底，最高 260px 滚动）。
- **元素编号变化**：`chat-conversation` 元素 10 之后整体 +1（原「AI 气泡 2」10→**11**、「用户头像 3」11→**12**……）。
  同样被带动的是 `chat-stories`（思考 **11 / 16**）与 `new-story-dialog`（思考 **17 / 22**）——
  这两个视图背后渲染的是同一条会话，所以跟着一起变。`chat-empty` / `settings-*` 无思考块，未受影响。
- **行为**：思考中自动展开（末尾闪烁光标）；正文一开始出现就自动收起；用户手动点过之后不再自动收。
- **判据集变更（T1）**：`chat-sink.test.mjs` 的「通道名只有 chatDelta/chatDone」扩成三通道，
  ChatDone 增加可选 `reasoning` 字段，并新增三条断言（思考走独立通道 / 不混进正文 / done 带全文）。

### 修订 23（2026-11-12）· 长期记忆页新增「对话摘要」分区

- **长期记忆页顶部新增「对话摘要（窗口外的对话）」**（`settings-memory` 元素 **4/5/6**）：总开关、触发条数、保留窗口、四段字符上限，加摘要概况与三个动作按钮。
- **元素编号整体后移 3 位**：原「记忆状态」4→**7**、「检索参数」8→**8**（追加在状态之后，实际为 8）、「试召回输入」9→**9**、「添加记忆」10→**10**；报位置请按新图。
- **页头文案改写**：明确本页有两层记忆（对话摘要 / 事实记忆），避免把两者当成同一件事。
- **行为**：配置改完**立即生效**（每次调用现读 settings），不需要重启；演示模式（mock）下不压缩。
- **测试**：`scripts/test/summary-store.test.mjs`（42 项）已接入 `pnpm test` 链尾。

### 修订 22（2026-11-08）· 世界书搜索 + 故事旁白

- **世界书编辑器新增条目搜索**（`worldbook-editor` 元素 **15**）：同时匹配条目标题与全部触发词，大小写无关；无命中时显示明确空态。新增元素使原列表/展开编号后移一位（列表 15→**16**、展开 16→**17**）。
- **故事区输入框左侧新增「对话 / 旁白」徽章**（`chat-story-drawer` 元素 **41**）：仅故事会话出现；选「旁白」后发送不触发 LLM，不创建 assistant 占位。
- **旁白以居中文字显示**（元素 **26「旁白 10」**）：无用户头像、无气泡，格式为「旁白：xxxxx」。
- **旁白持久化并进入下一轮模型上下文**：共享 `MessageRole` 新增 `narration`；主进程 `narrate` 只写 `sessions.json`，拼接历史时转为带「系统旁白：」前缀的 system 消息。
- **测试**：`scripts/test/story-narration.test.mjs`（12 项）+ `worldbook-editor.test.mjs` 新增搜索 6 项（共 83 项）；均通过。

## 已知约束

- 坐标只对 **1280x860** 有效；窗口更窄时响应式布局会变化，须重新出图。PNG 实际像素可能是 CSS 尺寸的 1.3 倍左右（Electron 的设备像素比），**报位置与 JSON 仍按 1280×860 的网格坐标**。
- **世界书搜索框在条目区顶部**：搜索是即时过滤，不会再请求磁盘；切换世界书 / 刷新列表后查询词会保留到当前弹层关闭，清空按钮在框右侧。
- **故事旁白的「对话 / 旁白」徽章只出现在故事会话**：普通 Chat / Agent 页面不显示；旁白发送后不会立即产生 AI 回复，必须在下一句「对话」发送时才进入模型上下文。
- **角色切换只在对话页**：`ComposerBar` 是唯一的切换入口；侧栏「新建对话」刻意不带角色参数，
  新建出来的对话跟随「新对话默认角色」。故事会话里那个选择器是置灰的 —— 它的角色属故事区（`story.json` 的 meta）。
- **切角色不会换记忆库**：长期记忆按「用户人设」分域，不按 AI 角色分域，切换角色后仍会召回同一批事实记忆。
- 元素编号按 DOM 顺序生成，**新增控件会让后面的编号后移** —— 改完 UI 必须重跑截图并重新生成本文。

2026-11-22（P6 补做）：删除桥接状态页面向用户的内部台账提示；仅重拍 settings-bridge-status 与隔离熔断夹具，状态元素仍为16/17/18/19、最高权重三件仍为13/14/15；仓库规范和文档模板改用内置校验。旧阶段“全局校验器本机缺失”和“白名单外残留”的记录仅为历史现场，不再作为当前操作步骤；桥接控件边界仍以任务baseline独立审计为准。

### Q12 归档重建（2026-11-28，待验收）

- `settings-story-rebuild` 元素20（N9–O9）为该故事的重建按钮；点击后二次确认，确认后显示删除轮数。
- `settings-story-recall` 保留配置与合计；本轮只重拍召回和重建两视图，其他43图沿用。
- 源码：`StoryRecallPanel.tsx` → story IPC → `rebuildStoryArchive`。返工S-07真实收益58.44%达标，88个game块逐字保留；M档人工验证仍待执行。本次未改UI，沿用前轮两张已验证定位图。
