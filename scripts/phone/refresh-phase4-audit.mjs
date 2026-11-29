import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
const base=path.resolve('../DOC/agent--ST桥接重构/task-手机连接/baseline')
const file=path.join(base,'p0-channels-matrix.json'),before=JSON.parse(fs.readFileSync(file,'utf8'))
execFileSync(process.execPath,['scripts/phone/audit-channels.mjs','--refresh'],{stdio:'inherit'})
const after=JSON.parse(fs.readFileSync(file,'utf8'))
const keys=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k]))
const semantic=keys.filter(k=>!['head','sourceHashes'].includes(k))
const changedHashes=[...new Set([...Object.keys(before.sourceHashes),...Object.keys(after.sourceHashes)])].filter(k=>before.sourceHashes[k]!==after.sourceHashes[k])
const result={status:semantic.length===0?'PASS':'FAIL',changedKeys:keys,semanticDifferences:semantic,changedHashes,beforeHead:before.head,afterHead:after.head,countsUnchanged:JSON.stringify(before.counts)===JSON.stringify(after.counts)}
fs.writeFileSync(path.join(base,'p4-audit-refresh.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));if(semantic.length)process.exitCode=1
