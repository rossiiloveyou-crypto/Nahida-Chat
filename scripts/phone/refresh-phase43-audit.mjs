import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {root,base,hash} from './verify-phase4.mjs'
const file=path.join(base,'p0-channels-matrix.json'),before=JSON.parse(fs.readFileSync(file,'utf8'))
execFileSync(process.execPath,['scripts/phone/audit-channels.mjs','--refresh'],{cwd:root,stdio:'inherit'})
const after=JSON.parse(fs.readFileSync(file,'utf8'))
const keys=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k]))
const semantic=keys.filter(k=>!['head','sourceHashes'].includes(k))
const receipt={status:semantic.length?'FAIL':'PASS',changedKeys:keys,semanticDifferences:semantic,changedHashes:Object.keys(after.sourceHashes).filter(k=>before.sourceHashes[k]!==after.sourceHashes[k]),counts:after.counts,baselineHash:hash(path.join(base,'../BASELINE.txt'))}
fs.writeFileSync(path.join(base,'p43-audit-refresh.json'),JSON.stringify(receipt,null,2)+'\n')
console.log(JSON.stringify(receipt));if(semantic.length)process.exitCode=1
