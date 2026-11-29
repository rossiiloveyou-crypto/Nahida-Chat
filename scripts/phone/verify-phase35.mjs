#!/usr/bin/env node
/** Capture the exact pnpm chain, compare per-suite baseline, and verify production build markers and unchanged chat kernel. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(entry=>entry.isDirectory()?walk(path.join(dir,entry.name)):[path.join(dir,entry.name)])
const files=walk(path.join(root,'src'))
const hashes=()=>Object.fromEntries(files.map(file=>[path.relative(root,file).replaceAll('\\','/'),createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))
const before=hashes(),commands=[]
const resume=process.argv.includes('--resume-checks')?JSON.parse(fs.readFileSync(path.join(base,'p35-verification.json'),'utf8')):null
if(resume&&(JSON.stringify(resume.sourceHashes)!==JSON.stringify(before)||!resume.sourceStableDuringRun||resume.commands.slice(0,3).length!==3||resume.commands.slice(0,3).some(row=>row.exit!==0)))throw Error('Source hash changed or reusable checks are incomplete')
// Retain unsuccessful/moving-source attempts instead of overwriting their history.
if(fs.existsSync(path.join(base,'p35-verification.json'))){
 const tag=new Date().toISOString().replaceAll(':','').replaceAll('.','-')
 for(const name of ['p35-verification.json','p35-typecheck.log','p35-full-test.log','p35-build.log','p35-audit.log','p35-whitelist.log','p35-contract.log','p35-stream.log']){const file=path.join(base,name);if(fs.existsSync(file))fs.copyFileSync(file,file+'.attempt-'+tag,fs.constants.COPYFILE_EXCL)}
}
for(const [id,command]of [['typecheck','pnpm typecheck'],['full-test','pnpm test'],['build','pnpm build'],['audit','node scripts/phone/audit-channels.mjs --check'],['whitelist','node scripts/phone/gen-whitelist.mjs --check'],['contract','node scripts/phone/probe-phone-stream-contract.mjs'],['stream','node scripts/phone/probe-phone-stream.mjs'],['export','node scripts/phone/probe-phone-export.mjs']]){
 if(resume&&['typecheck','full-test','build'].includes(id)){
  const prior=resume.commands.find(row=>row.command===command)
  if(!prior||prior.exit!==0)throw Error('Missing reusable command '+command)
  commands.push({...prior,reused:true,reusedSourceVerification:resume.recorded,logSha256:createHash('sha256').update(fs.readFileSync(path.join(base,prior.log))).digest('hex')});continue
 }
 const log=path.join(base,'p35-'+id+'.log'),fd=fs.openSync(log,'w'),started=new Date().toISOString()
 const child=spawn(command,{cwd:root,env,shell:true,stdio:['ignore',fd,fd]})
 const result=await new Promise((done,fail)=>{child.once('error',fail);child.once('close',(exit,signal)=>done({exit,signal}))});fs.closeSync(fd)
 commands.push({command,started,finished:new Date().toISOString(),...result,log:path.basename(log)});console.log(JSON.stringify(commands.at(-1)))
 // Keep failures explicit but finish independent diagnostics and build checks.
}
function parseLog(text){
 let active='unknown',index=0;const suites=[],failures=[]
 for(const raw of text.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/)){
  const command=raw.match(/(?:^\$ |^> |^\s*)(?:env\s+\S+\s+)?node\s+(scripts\/test\/\S+?\.mjs)\b/);if(command){active=command[1];index=0}
  const summary=raw.trim().match(/(?:^|[：:]\s*)共\s*(\d+)\s*项\s*(?:[，,]\s*通过\s*(\d+)\s*项|通过)/)
  if(summary){const total=Number(summary[1]),passed=Number(summary[2]??summary[1]);suites.push({id:active+'#'+(++index),total,passed});if(total!==passed)failures.push(active+': '+raw.trim())}
  if(/^\s*(?:FAIL\b|✗|×|not ok\b)/.test(raw))failures.push(active+': '+raw.trim())
 }return{suites,cases:suites.reduce((n,row)=>n+row.passed,0),failures}
}
const previous=parseLog(fs.readFileSync(path.join(base,'p0-full-test.log'),'utf8')),current=parseLog(fs.readFileSync(path.join(base,'p35-full-test.log'),'utf8'))
const after=new Map(current.suites.map(row=>[row.id,row]))
const differences=previous.suites.flatMap(row=>{const next=after.get(row.id);return !next||next.total<row.total||next.passed<row.passed?[{before:row,after:next??null}]:[]})
const newFailures=current.failures.filter(row=>!previous.failures.includes(row))
const built=['out/main/index.js','out/renderer/index.html'].map(file=>({file,exists:fs.existsSync(path.join(root,file)),mtime:fs.existsSync(path.join(root,file))?fs.statSync(path.join(root,file)).mtimeMs:0}))
const newestSource=Math.max(...files.map(file=>fs.statSync(file).mtimeMs))
const rendererFiles=walk(path.join(root,'out/renderer')).filter(file=>file.endsWith('.js'))
const rendererSource=rendererFiles.map(file=>fs.readFileSync(file,'utf8')).join('\n')
const mainSource=fs.readFileSync(path.join(root,'out/main/index.js'),'utf8')
const markers={ticketEndpoint:rendererSource.includes('/api/ticket'),eventsEndpoint:rendererSource.includes('/api/events?ticket='),pairing403:rendererSource.includes('ticket_failed'),serverBuffering:mainSource.includes('X-Accel-Buffering'),exportNavigation:rendererSource.includes('/api/export?ticket='),exportTicket:mainSource.includes('/api/export/ticket')}
const kernelFiles=['src/main/features/chat/chatService.ts','src/main/features/chat/sink.ts','src/main/features/tools/permission.ts']
const kernelDiff=execFileSync('git',['diff','d9da6c3','--',...kernelFiles],{cwd:root,encoding:'utf8'})
const stable=JSON.stringify(before)===JSON.stringify(hashes())
const pass=commands.length===8&&commands.every(row=>row.exit===0)&&previous.suites.length>0&&current.suites.length>=previous.suites.length&&current.cases>=previous.cases&&differences.length===0&&newFailures.length===0&&stable&&Object.values(markers).every(Boolean)&&kernelDiff===''
const result={status:pass?'PASS':'FAIL',recorded:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),node:process.version,commands,comparison:{differences,newFailures,previous:{suites:previous.suites.length,cases:previous.cases},current:{suites:current.suites.length,cases:current.cases},suiteRows:current.suites},sourceStableDuringRun:stable,sourceHashes:before,probeHashes:Object.fromEntries(['scripts/phone/probe-phone-stream.mjs','scripts/phone/probe-phone-stream-contract.mjs','scripts/phone/verify-phase35.mjs','scripts/phone/probe-phone-export.mjs'].map(file=>[file,createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')])),build:{markers,artifacts:built},kernelUnchanged:kernelDiff==='',anchor:'d9da6c3',baselinePolicy:'BASELINE.txt remains the immutable P0 comparator; this receipt binds uncommitted P3.5 sources by hashes, not by HEAD alone.'}
fs.writeFileSync(path.join(base,'p35-verification.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({...result,sourceHashes:undefined,comparison:{...result.comparison,suiteRows:undefined}}));process.exitCode=pass?0:1