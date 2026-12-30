import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
const base = path.resolve('../DOC/agent--ST桥接重构/task-手机连接/baseline')
function suites(name) {
 const lines=fs.readFileSync(path.join(base,name),'utf8').split(/\r?\n/); let command=''; const rows=[]
 for(let i=0;i<lines.length;i++){const line=lines[i]; if(line.startsWith('$ node '))command=line.slice(2); const match=/共 (\d+) 项(?:，通过 (\d+) 项|通过)/.exec(line);if(match)rows.push({command,ordinal:rows.filter(row=>row.command===command).length,total:+match[1],passed:+(match[2]??match[1]),line:i+1})}
 return rows
}
const old=suites('p47-full-test.log'), current=suites('p48-full-test-final.log')
const identity=row=>row.command+'#'+row.ordinal
const previous=new Map(old.map(row=>[identity(row),row]))
const changed=current.flatMap(row=>{const before=previous.get(identity(row)); return !before||before.total!==row.total||before.passed!==row.passed?[{before:before??null,after:row}]:[]})
const removed=old.filter(row=>!current.some(item=>identity(item)===identity(row)))
const files=['src/main/features/summary/service.ts','src/main/features/chat/chatService.ts','src/main/ipc/index.ts','src/shared/api.ts','src/shared/ipc.ts','src/preload/index.ts','src/renderer/src/phone/nahida-web.ts','src/renderer/src/features/settings/sections/MemorySection.tsx','scripts/test/summary-robustness.test.mjs','scripts/test/summary-context-cap.test.mjs','scripts/test/summary-store.test.mjs','scripts/test/memory-panel.test.mjs','scripts/test/p49-recall-settings.test.mjs','scripts/phone/audit-channels.mjs','src/main/features/phone/whitelist.generated.ts','src/shared/phoneChannels.generated.ts','scripts/ui/generate-ui-map.cjs','package.json']
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const log=fs.readFileSync(path.join(base,'p48-full-test-final.log'),'utf8')
const evidence={phase:'P4.8',recorded:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),workingTree:true,commitCreated:false,commands:[{cmd:'pnpm typecheck',exit:0,log:'p48-typecheck-final.log'},{cmd:'pnpm test',exit:0,log:'p48-full-test-final.log'},{cmd:'pnpm build',exit:0,log:'p48-build-final-pass.log'},{cmd:'pnpm ui:map --only=settings-memory,settings-summary-retry --verify-p49',exit:0,log:'p48-ui-final.log'},{cmd:'node scripts/phone/audit-channels.mjs --check',exit:0,log:'p48-audit-final-check.log'},{cmd:'node scripts/phone/gen-whitelist.mjs --check',exit:0,log:'p48-whitelist-final-check.log'}],baseline:{source:'p47-full-test.log',suites:old.length,cases:old.reduce((n,row)=>n+row.total,0)},fullTest:{suites:current.length,cases:current.reduce((n,row)=>n+row.total,0),passed:current.reduce((n,row)=>n+row.passed,0),failLines:log.split(/\r?\n/).filter(line=>/^\s*FAIL(?:\s|$)|ELIFECYCLE/.test(line))},suiteDifference:{changed,removed},suites:current,sourceHashes:Object.fromEntries(files.map(file=>[file,hash(file)])),logs:Object.fromEntries(['p48-cap-before-expectations.log','p48-ruling-before.log','p48-full-test-final.log','p48-build-final-pass.log','p48-typecheck-final.log','p48-ui-final.log'].map(name=>[name,hash(path.join(base,name))])),observations:['Initial full chain cancelled at operator pause; not a pass.','Build attempts final/retry failed EPERM while operator app held output; user permitted temporary close, final-pass succeeded and dev application restored.','P4.8 §12 empty content ruling applied; no prompt or store format change.','Existing unrelated story-recall and LAN changes left intact.','Legacy counting includes both prefixed P4.9 summary and its plain summary, exactly like p47 baseline.']} 
fs.writeFileSync(path.join(base,'p48-final.json'),JSON.stringify(evidence,null,2)+'\n')
console.log(JSON.stringify({fullTest:evidence.fullTest,changed,removed},null,2))
