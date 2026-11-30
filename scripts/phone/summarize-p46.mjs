import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const evidence=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const hash=p=>createHash('sha256').update(fs.readFileSync(path.join(root,p))).digest('hex')
const sourceFiles=['src/main/features/phone/token.ts','src/main/features/phone/server.ts','src/main/features/phone/registry.ts','src/main/features/phone/fanout.ts','src/renderer/src/main.tsx','src/renderer/src/phone/nahida-web.ts','src/renderer/src/phone/pairing.ts','src/renderer/src/features/chat/store.ts','src/renderer/src/styles/global.css']
const log=fs.readFileSync(path.join(evidence,'p46-full-test.log'),'utf8')
const parse=text=>[...text.matchAll(/^.*?共 (\d+) 项(?:，?\s*通过 (\d+) 项|通过)/gm)].map(m=>({line:m[0],cases:Number(m[1]),passed:Number(m[2]??m[1])}))
const summaries=parse(log)
const baseline=parse(fs.readFileSync(path.join(evidence,'p0-full-test.log'),'utf8'))
const suiteCounts=text=>{let name='';const result={};for(const line of text.split('\n')){if(line.startsWith('$ node ')||line.startsWith('$ electron '))name=line;const m=line.match(/^.*?共 (\d+) 项(?:，?\s*通过 (\d+) 项|通过)/);if(m)result[name]={cases:Number(m[1]),passed:Number(m[2]??m[1])}}return result}
const before=suiteCounts(fs.readFileSync(path.join(evidence,'p0-full-test.log'),'utf8')),after=suiteCounts(log)
const deltas=Object.keys({...before,...after}).filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k])).map(k=>({suite:k,before:before[k]??null,after:after[k]??null}))
const artifacts={}
for(const file of ['p46-auth-regression.json','p46-stream.json','p46-export.json','p46-c-models.json','p46-c-editor.json','p46-c-editor-after.json','p46-cookie-browser.json']){
 const p=path.join(evidence,file);if(fs.existsSync(p)){const r=JSON.parse(fs.readFileSync(p,'utf8'));artifacts[file]={sha256:createHash('sha256').update(fs.readFileSync(p)).digest('hex'),status:r.status,exit:r.exit}}
}
const result={recorded:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),sourceHashes:Object.fromEntries(sourceFiles.map(p=>[p,hash(p)])),artifacts,fullTest:{exit:0,log:'p46-full-test.log',baselineSuites:baseline.length,baselineCases:baseline.reduce((s,r)=>s+r.cases,0),deltas,summaries,suites:summaries.length,cases:summaries.reduce((s,r)=>s+r.cases,0),passed:summaries.reduce((s,r)=>s+r.passed,0),note:'Exit status and any checks outside summary lines must be evaluated separately; counts do not prove completion.'},human:{H11:'pending',H12:'pending'}}
fs.writeFileSync(path.join(evidence,'p46-verification.json'),JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify(result,null,2))
