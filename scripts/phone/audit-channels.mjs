#!/usr/bin/env node
/** Phase 0 v3 contract audit. No source mutation; --check never writes. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const require = createRequire(path.join(root, 'package.json'))
const ts = require('typescript')
const target = path.resolve(root, '../DOC/agent--ST桥接重构/task-手机连接')
const check = process.argv.includes('--check')
const rel = file => path.relative(root, file).replaceAll('\\', '/')
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith('.ts') ? [path.join(dir, e.name)] : [])
const parse = file => ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
const visit = (node, fn) => { fn(node); ts.forEachChild(node, child => visit(child, fn)) }
const location = (sf, node) => ({ file: rel(sf.fileName), line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 })
const unwrap = node => { while (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isSatisfiesExpression(node)) node = node.expression; return node }
const constants = []
for (const [file, object] of [['src/shared/ipc.ts', 'IPC'], ['src/shared/bridge.ts', 'BRIDGE_IPC']]) {
  const sf = parse(path.join(root, file))
  visit(sf, node => {
    if (!ts.isVariableDeclaration(node) || node.name.getText(sf) !== object || !node.initializer) return
    const value = unwrap(node.initializer)
    if (!ts.isObjectLiteralExpression(value)) throw new Error('Nonliteral channel object: ' + object)
    for (const prop of value.properties) {
      if (!ts.isPropertyAssignment(prop) || !ts.isStringLiteralLike(prop.initializer)) throw new Error('Unresolved channel constant: ' + prop.getText(sf))
      constants.push({ symbol: object + '.' + prop.name.getText(sf), channel: prop.initializer.text, ...location(sf, prop) })
    }
  })
}
const bySymbol = new Map(constants.map(c => [c.symbol, c]))
const handles = [], listeners = [], subscriptions = [], eventOccurrences = [], eventUses = []
const mainFiles = walk(path.join(root, 'src/main'))
for (const file of [...mainFiles, path.join(root, 'src/preload/index.ts')]) {
  const sf = parse(file)
  const inIpc = rel(file).startsWith('src/main/ipc/')
  if (inIpc) {
    const lines = sf.text.split(/\r?\n/)
    lines.forEach((snippet, i) => { if (/\bevent\b/.test(snippet)) eventOccurrences.push({ file: rel(file), line: i + 1, snippet: snippet.trim() }) })
  }
  visit(sf, node => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sf)
      const first = node.arguments[0]
      if (first && ['ipcMain.handle', 'ipcMain.on', 'subscribe', 'ipcRenderer.invoke'].includes(callee)) {
        const symbol = first.getText(sf)
        const constant = bySymbol.get(symbol)
        const row = { symbol, channel: constant?.channel ?? (ts.isStringLiteralLike(first) ? first.text : null), ...location(sf, node) }
        if (callee === 'ipcMain.handle') handles.push(row)
        else if (callee === 'ipcMain.on') listeners.push(row)
        else subscriptions.push({ ...row, kind: callee })
      }
    }
    if (inIpc && ts.isIdentifier(node) && node.text === 'event' && !(ts.isParameter(node.parent) && node.parent.name === node)) {
      const parent = node.parent
      let kind = 'unsupported'
      if (ts.isPropertyAccessExpression(parent) && parent.expression === node && parent.name.text === 'sender') {
        const use = parent.parent
        if (ts.isCallExpression(use) && use.expression.getText(sf) === 'BrowserWindow.fromWebContents') kind = 'window-dialog'
        else if (ts.isCallExpression(use) && /^chatService\.(send|requestReply|retry|resendFrom)$/.test(use.expression.getText(sf))) kind = 'chat-sender'
        else if (ts.isVariableDeclaration(use) && use.name.getText(sf) === 'sender') kind = 'progress-sender'
      }
      eventUses.push({ ...location(sf, node), expression: parent.getText(sf), kind, snippet: sf.text.split(/\r?\n/)[sf.getLineAndCharacterOfPosition(node.getStart(sf)).line].trim() })
    }
  })
}
const handleSymbols = new Set(handles.map(h => h.symbol))
const pushSymbols = new Set(subscriptions.filter(s => s.kind === 'subscribe').map(s => s.symbol))
const missingHandle = constants.filter(c => !handleSymbols.has(c.symbol))
const unknownHandles = handles.filter(h => !bySymbol.has(h.symbol))
const unexplained = missingHandle.filter(c => !pushSymbols.has(c.symbol) && !listeners.some(l => l.symbol === c.symbol))
const duplicateHandles = handles.filter((h, i) => handles.findIndex(x => x.channel === h.channel) !== i)
// v3 extends the original AST collection; legacy evidence is immutable.
const { createHash } = await import('node:crypto')
const cfg = ts.readConfigFile(path.join(root, 'tsconfig.node.json'), ts.sys.readFile)
const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, root)
const program = ts.createProgram(parsed.fileNames, parsed.options)
const checker = program.getTypeChecker()
const details = new Map(), sourceHashes = {}
for (const sf of program.getSourceFiles()) {
  if (!rel(sf.fileName).startsWith('src/')) continue
  sourceHashes[rel(sf.fileName)] = createHash('sha256').update(sf.text).digest('hex')
  visit(sf, n => {
    if (!ts.isCallExpression(n) || !n.arguments[0]) return
    const symbol = n.arguments[0].getText(sf), callee = n.expression.getText(sf), cb = n.arguments[1]
    if (!bySymbol.has(symbol) || !cb) return
    if (callee === 'ipcMain.handle' && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) details.set(symbol, { sf, cb, type: checker.getReturnTypeOfSignature(checker.getSignatureFromDeclaration(cb)) })
    if (callee === 'subscribe' && rel(sf.fileName) === 'src/preload/index.ts') {
      const sig = checker.getSignaturesOfType(checker.getTypeAtLocation(cb), ts.SignatureKind.Call)[0], param = sig?.getParameters()[0]
      if (param) details.set(symbol, { sf, cb, type: checker.getTypeOfSymbolAtLocation(param, cb) })
    }
  })
}
function flatten(type, at, prefix = '', seen = new Set(), depth = 0) {
  if (!type || depth > 18) return []
  if (type.flags & ts.TypeFlags.Union) return type.types.flatMap(t => flatten(t, at, prefix, seen, depth + 1))
  const promised = checker.getPromisedTypeOfPromise(type)
  if (promised) return flatten(promised, at, prefix, seen, depth + 1)
  if (checker.isArrayType(type) || checker.isTupleType(type)) return checker.getTypeArguments(type).flatMap(t => flatten(t, at, prefix + '[]', seen, depth + 1))
  if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return [{ path: prefix || '$', type: checker.typeToString(type), opaque: true }]
  if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || seen.has(type)) return []
  const next = new Set(seen).add(type), out = []
  for (const p of checker.getPropertiesOfType(type)) {
    const name = p.getName(), d = p.valueDeclaration ?? p.declarations?.[0]
    if (name.startsWith('__') || (d && !rel(d.getSourceFile().fileName).startsWith('src/'))) continue
    const key = prefix ? prefix + '.' + name : name, t = checker.getTypeOfSymbolAtLocation(p, at)
    out.push({ path: key, type: checker.typeToString(t), ...(d ? location(d.getSourceFile(), d) : {}) }, ...flatten(t, at, key, next, depth + 1))
  }
  const index = checker.getIndexTypeOfType(type, ts.IndexKind.String)
  if (index) out.push(...flatten(index, at, prefix + '.*', next, depth + 1))
  return out
}
const deferred = {
  transferImport: ['showOpenDialog', '依赖 transfer:pick-import 的预览凭据；替代选择交互暂缓（J-06）'],
  transferPickImport: ['showOpenDialog', '需要替代桌面导入文件选择及预览凭据取得交互'],
  promptOpen: ['shell.openPath', '需要替代打开提示词库文件夹的交互'],
  promptOpenUserRoot: ['shell.openPath', '需要替代打开用户角色根目录的交互'],
  promptOpenCharacter: ['shell.openPath', '需要替代打开角色文件夹的交互'],
  workspacePickDir: ['showOpenDialog', '需要替代工作区目录选择交互'],
  workspaceOpen: ['shell.openPath', '需要替代打开工作区文件夹的交互'],
  memoryOpenModel: ['shell.openPath', '需要替代打开模型文件夹的交互'],
  memoryOpenDir: ['shell.openPath', '需要替代打开记忆数据文件夹的交互'],
  observeOpenDir: ['shell.openPath', '需要替代打开旁听数据文件夹的交互'],
  storyPickWorldbookDir: ['showOpenDialog', '需要替代故事世界书目录选择交互'],
  worldbookPickDir: ['showOpenDialog', '需要替代世界书目录选择交互'],
  worldbookPickFile: ['showOpenDialog', '需要替代世界书文件选择交互'],
  openLog: ['log-window', '需要替代打开桌面日志窗口的交互']
}
const pathOverrides = { workspacePickDir: ['$（目录）'], worldbookPickDir: ['$（目录）'], worldbookPickFile: ['$（文件）'], storyPickWorldbookDir: ['$（目录）'] }
const credentials = /^(apiKey|apiKeyEnc|password|secret|accessToken|refreshToken|authorization|captcha|token|code)$/i
const pathFields = /^(?:.*(?:Dir|Root|Path)|root|dir|path|cwd|file|target)$/
const unique = a => [...new Set(a)].sort()
const rows = constants.map(c => {
  const key=c.symbol.split('.')[1], h=handles.filter(x=>x.symbol===c.symbol), l=listeners.filter(x=>x.symbol===c.symbol), triggers=subscriptions.filter(x=>x.symbol===c.symbol), d=details.get(c.symbol)
  const direction=c.symbol==='BRIDGE_IPC.turn'?'reserved':h.length?'invoke':pushSymbols.has(c.symbol)?'push':l.length?'inbound':'unknown'
  const fields=d?flatten(d.type,d.cb):[]
  const secrets=unique(fields.filter(f=>credentials.test(f.path.split('.').at(-1).replaceAll('[]',''))).map(f=>f.path))
  const paths=unique([...fields.filter(f=>!f.path.endsWith('relativePath')&&pathFields.test(f.path.split('.').at(-1).replaceAll('[]',''))).map(f=>f.path),...(pathOverrides[key]??[])])
  let exposure='是', keyword='', reason=''
  if(deferred[key]) { exposure='暂缓'; [keyword,reason]=deferred[key] }
  if(key==='transferExport') { exposure='专案'; keyword='http-download'; reason='M7/D9：HTTP 下载替代 showSaveDialog 写盘；P3.5 复用 serializeNc/serializeSt' }
  if(c.channel.startsWith('wipe:')) { exposure='否'; keyword='M8'; reason='M8 已拍板：手机端永久 unsupported，清空全部数据仅限桌面' }
  if(c.channel.startsWith('phone:')) { exposure='否'; keyword='desktop-control'; reason='配对码、设备管理与服务启停仅限桌面 IPC，手机 HTTP 不开放' }
  const notes=[]
  if(direction==='reserved') notes.push('唯一豁免，保留并排除所有端点与手机调用白名单')
  if(direction==='push') notes.push('仅 SSE 候选，不是 HTTP invoke 入口')
  if(direction==='inbound') notes.push('仅隐藏 ST 窗口单向入站，必须保留 source.sender 身份校验；非手机调用入口')
  if(key==='transferImport') notes.push('纯参数 handler，但依赖 pick-import 的临时 token；预览选择交互暂缓，P4 配套衔接')
  if(fields.some(f=>f.opaque)) notes.push('含动态载荷；类型不证明无泄漏，P1 响应与 SSE 做 D3 全量扫描')
  return {...c,direction,registration:[...h,...l],triggers,event:eventUses.filter(e=>d&&h.some(r=>r.file===e.file)&&e.line>=location(d.sf,d.cb).line&&e.line<=d.sf.getLineAndCharacterOfPosition(d.cb.end).line+1),exposure,keyword,reason,phoneInvoke:direction==='invoke'&&exposure==='是',phonePush:direction==='push'&&exposure==='是',returnType:d?checker.typeToString(d.type,d.cb,ts.TypeFormatFlags.NoTruncation).replace(/import\("[^"]+"\)\./g,''):direction==='inbound'?'BridgePageEvent / unknown payload':'无端点',secretFields:secrets,redaction:secrets.map(f=>f.endsWith('apiKeyEnc')?f+'：删除字段':f.endsWith('apiKey')?f+'：置空串；写请求须保留主进程原密钥语义':f+'：操作凭据仅限本操作，不作手机鉴权，不进日志'),absolutePathFields:paths,returnFields:fields,notes}
})
const differences=(a,b)=>({onlyConstants:unique(a.filter(x=>!b.includes(x))),onlyEndpoints:unique(b.filter(x=>!a.includes(x)))})
const sets={invoke:differences(rows.filter(r=>r.direction==='invoke').map(r=>r.symbol),handles.map(r=>r.symbol)),push:differences(rows.filter(r=>r.direction==='push').map(r=>r.symbol),[...pushSymbols]),inbound:differences(rows.filter(r=>r.direction==='inbound').map(r=>r.symbol),listeners.map(r=>r.symbol))}
const violations=[]
const desktopOnly=['IPC.phoneStatus','IPC.phoneControl']
// P4.8 最小手动恢复入口：新增 invoke，不改变既有通道身份/分区。
const phaseAdditions=['IPC.summaryRetry']
const invokeReferences=subscriptions.filter(s=>s.kind==='ipcRenderer.invoke').map(s=>s.symbol)
const invokeDiff=differences(invokeReferences,handles.map(h=>h.symbol))
if(invokeDiff.onlyConstants.length||invokeDiff.onlyEndpoints.length) violations.push('preload invoke / main handle difference')
for(const [k,d] of Object.entries(sets)) if(d.onlyConstants.length||d.onlyEndpoints.length) violations.push(k+' endpoint difference')
if(unknownHandles.length||duplicateHandles.length||unique(constants.map(c=>c.channel)).length!==constants.length) violations.push('unknown or duplicate endpoints')
const reserved=rows.find(r=>r.symbol==='BRIDGE_IPC.turn')
if(!reserved||reserved.registration.length||reserved.triggers.length||rows.some(r=>r.direction==='unknown')) violations.push('unexplained or changed reserved channel')
if(eventUses.length!==8||eventUses.filter(e=>e.kind==='chat-sender').length!==4||eventUses.filter(e=>e.kind==='progress-sender').length!==1||eventUses.filter(e=>e.kind==='window-dialog').length!==3) violations.push('event semantics changed')
const keywords=['showOpenDialog','showSaveDialog','shell.openPath','log-window','http-download','M8','desktop-control']
for(const r of rows) {
 if(!['是','暂缓','专案','否'].includes(r.exposure)||(r.exposure!=='是'&&(!r.reason||!keywords.includes(r.keyword)))) violations.push('unclassified '+r.symbol)
 if(r.exposure==='否'&&!((r.channel.startsWith('wipe:')&&r.keyword==='M8')||(desktopOnly.includes(r.symbol)&&r.keyword==='desktop-control'))) violations.push('unapproved denial '+r.symbol)
 if(r.direction==='invoke'&&!details.has(r.symbol)) violations.push('missing return review '+r.symbol)
}
const head=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
const legacy=JSON.parse(fs.readFileSync(path.join(target,'baseline/p0-channels.json'),'utf8'))
// P1 intentionally adds desktop control and shifts source lines. Preserve the immutable P0 identities and semantic inventory.
const identity = row => ({symbol:row.symbol,channel:row.channel,file:row.file})
const originalConstants=legacy.channels.map(identity)
const currentConstants=constants.filter(row=>![...desktopOnly,...phaseAdditions].includes(row.symbol)).map(identity)
const originalHandles=legacy.handles.map(identity), currentHandles=handles.filter(row=>![...desktopOnly,...phaseAdditions].includes(row.symbol)).map(identity)
const sorted = rows => JSON.stringify(rows.toSorted((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))
if(sorted(originalConstants)!==sorted(currentConstants)||sorted(originalHandles)!==sorted(currentHandles)||sorted(legacy.listeners.map(identity))!==sorted(listeners.map(identity))) violations.push('P0 identity changed beyond explicit P1 desktop/P4.8 retry additions')
const eventIdentity=({file,kind,snippet})=>({file,kind,snippet})
if(sorted(legacy.eventUses.map(eventIdentity))!==sorted(eventUses.map(eventIdentity))) violations.push('P0 semantic event identity changed')
const contract='dispatch 表可行：8 处语义 event 引用中，5 处可用 WebContentsLike 桩满足、3 处系统对话框通道不进白名单。'
const matrix={schemaVersion:3,head,parser:'typescript@'+ts.version,scope:'static-source-contract; P1 runtime payload verification remains required',exemption:{symbol:'BRIDGE_IPC.turn',decision:'保留、登记、排除'},sets,counts:{constants:rows.length,invoke:handles.length,push:pushSymbols.size,inbound:listeners.length,reserved:1,exposure:Object.fromEntries(['是','暂缓','专案','否'].map(k=>[k,rows.filter(r=>r.exposure===k).length])),unclassified:rows.filter(r=>!r.exposure).length},channels:rows,invokeWhitelist:rows.filter(r=>r.phoneInvoke).map(r=>r.channel),pushWhitelist:rows.filter(r=>r.phonePush).map(r=>r.channel),eventUses,regexEvidence:{wholeWordLines:eventOccurrences.length,eventPatternLines:eventOccurrences.filter(e=>/event[.)]/.test(e.snippet)).length},sourceHashes:Object.fromEntries(Object.entries(sourceHashes).sort()),contract,violations}
const cell=x=>String(x).replaceAll('|','&#124;').replaceAll('\n',' ')
const md=['# PHONE 通道能力矩阵（P0 v3）','','> 由 scripts/phone/audit-channels.mjs 机械生成。手机暴露区与传输方向独立：HTTP 只取 invoke 且“是”；push 进入 SSE；inbound/reserved 不作为手机调用入口。','> 密钥列是返回类型的字段级审查，覆盖间接 Settings/ModelProfileCatalog 返回；任意正文、异常、Record/unknown 仍须 P1 的 D3 响应全量扫描。','','| 通道名 | 常量出处 | 注册出处 | 方向 | 吃 event? | 手机端暴露 | 理由/关键词 | 返回值含密钥? | 含绝对路径 | 返回契约/备注 |','|---|---|---|---|---|---|---|---|---|---|',...rows.map(r=>'| '+[r.channel,r.file+':'+r.line,r.registration.map(h=>h.file+':'+h.line).join('; ')||(r.direction==='push'?r.triggers.map(t=>t.file+':'+t.line+' (subscribe)').join('; '):'无（预留）'),r.direction,r.event.map(e=>e.kind+'@'+e.line).join('; ')||'否',r.exposure,r.keyword?r.keyword+'：'+r.reason:'',r.secretFields.length?'是；'+r.redaction.join('; '):'否（无结构化凭据字段）',r.absolutePathFields.length?'是；'+r.absolutePathFields.join('; '):'否（类型字段未发现；异常仍需扫描）',r.returnType+'；'+r.notes.join('；')].map(cell).join(' | ')+' |'),'','## event 语义清单','',...eventUses.map(e=>'- '+e.file+':'+e.line+' — '+e.kind+' — '+e.snippet),'','正则辅助：整词 '+matrix.regexEvidence.wholeWordLines+' 行；event[.)] '+matrix.regexEvidence.eventPatternLines+' 行。包含参数声明，只有语义引用参与 A-03。','','## P1 HTTP invoke 白名单（逐条）','',...matrix.invokeWhitelist.map(c=>'- '+c),'','## SSE 推送候选（逐条）','',...matrix.pushWhitelist.map(c=>'- '+c),'','## 交接','', '- Settings 与 ModelProfileCatalog 的读写回包均需字段脱敏。手机提交空 apiKey 时，P1 须明确保留原密钥与显式清除密钥的区分。','- app:info 的 userDataPath/promptRoot 按总蓝图移除；其他绝对路径由 P1 决定脱敏方式，保持全功能遥控目标。','- bridge:event 保持隐藏窗口来源鉴权；bridge:turn 保留但排除。','- transfer:import 依赖暂缓的文件预览 token；transfer:export 专案复用同一序列化。wipe:* 仅按 M8 排除。','- 静态类型审查不能证明任意正文或第三方异常不含秘密，P1 对 JSON 与 SSE 的实际返回全文验证 D3。','','## 契约结论','',contract,''].join('\n')
const out=path.join(target,'baseline/p0-channels-matrix.json'),doc=path.join(target,'PHONE-通道矩阵.md')
if(check) {
 if(JSON.stringify(JSON.parse(fs.readFileSync(out,'utf8')))!==JSON.stringify(matrix)) violations.push('matrix evidence drift')
 const saved=fs.readFileSync(doc,'utf8')
 if(saved!==md) violations.push('markdown differs from generated source')
 if(saved.split('\n').filter(l=>l.startsWith('| ')&&!l.startsWith('| 通道名')).length!==rows.length) violations.push('matrix row mismatch')
} else {
 if(violations.length) throw new Error(JSON.stringify(violations))
 for(const f of [out,doc]) if(fs.existsSync(f)) {
  if(!process.argv.includes('--refresh')) throw new Error('Use --refresh after review; preserve existing artifact: '+f)
  const archive=f+'.review-'+Date.now(); fs.copyFileSync(f,archive,fs.constants.COPYFILE_EXCL); fs.unlinkSync(f)
 }
 fs.writeFileSync(out,JSON.stringify(matrix,null,2)+'\n',{flag:'wx'})
 fs.writeFileSync(doc,md,{flag:'wx'})
}
console.log(JSON.stringify({...matrix.counts,sets,secretChannels:rows.filter(r=>r.secretFields.length).map(r=>({channel:r.channel,fields:r.secretFields})),pathChannels:rows.filter(r=>r.absolutePathFields.length).length,events:eventUses.length,regexEvidence:matrix.regexEvidence,invokeWhitelistCount:matrix.invokeWhitelist.length,violations,contract,check},null,2))
process.exitCode=violations.length?1:0
