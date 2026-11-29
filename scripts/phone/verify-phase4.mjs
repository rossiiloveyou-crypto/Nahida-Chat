#!/usr/bin/env node
/** Capture P4 commands without laundering nonzero exits. Importing is read-only. */
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
export const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
export const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
export const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex')
export const immutableBaseline={
 '../BASELINE.txt':'8fda8237ac1564c281c7251fc82325f644f148a3c480755b66ac2bf55ec2f38c',
 'p0-full-test.log':'bd2418fccb9f7f84e407c17c59e9917f7838bc71ee53c90b9981a697153db5b1'
}
export const probePaths=['scripts/phone/verify-phase4.mjs','scripts/phone/probe-phone-layout.mjs','scripts/phone/compare-phase4-desktop.cjs','scripts/phone/refresh-phase4-audit.mjs']
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)])
export const sourceHashes=()=>Object.fromEntries(walk(path.join(root,'src')).map(f=>[path.relative(root,f).split(path.sep).join('/'),hash(f)]))
export const probeHashes=()=>Object.fromEntries(probePaths.map(f=>[f,hash(path.join(root,f))]))
export const hashDifferences=(a,b)=>[...new Set([...Object.keys(a??{}),...Object.keys(b??{})])].filter(k=>a?.[k]!==b?.[k])
export function parseLog(text,log='input'){
 let active='unknown',index=0
 const suites=[],failures=[],diagnostics=[],errors=[],executed=[]
 for(const [offset,raw] of text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').split(/\r?\n/).entries()){
  const line=raw.trim(),where={log,line:offset+1}
  // Anchored command only: never treat the printed whole && chain as execution.
  const command=line.match(/^(?:\$\s+|>\s+)?(?:env\s+(?:-u\s+\S+|\S+=\S+)\s+)*node\s+["']?(scripts[\\/]test[\\/][^\s"']+\.mjs)["']?(?:\s|$)/)
  if(command){active=command[1].replaceAll('\\','/');index=0;executed.push({suite:active,...where})}
  const summary=line.match(/(?:^|[：:]\s*)共\s*(\d+)\s*项\s*(?:[，,]\s*通过\s*(\d+)\s*项|通过)/)
  if(summary){
   const total=Number(summary[1]),passed=Number(summary[2]??summary[1]),id=active+'#'+(++index)
   const row={id,suite:active,total,passed,...where};suites.push(row)
   if(active==='unknown'||passed>total)errors.push({kind:'invalid-summary',...row})
   if(total!==passed)failures.push({key:id+':summary',suite:active,kind:'summary',text:line,...where})
  }
  if(/^(?:FAIL(?:ED)?\b|✗|✘|×|not ok\b|AssertionError\b|(?:Type|Reference|Syntax|Range|Aggregate)Error:|Error:|ERR_ASSERTION\b)/.test(line)){
   const marker=line.match(/^(?:FAIL\s+)(B-?0?[456])\b/)
   const caseId=marker?'B-'+marker[1].replace(/\D/g,'').padStart(2,'0'):null
   failures.push({key:active+':'+line,suite:active,caseId,kind:'check',text:line,...where})
  }
  const chromium=line.match(/^Q2_CHROMIUM_CHECKS\s+(\d+)\/(\d+)\s*$/)
  if(chromium){const passed=Number(chromium[1]),total=Number(chromium[2]);diagnostics.push({kind:'chromium',suite:active,passed,total,...where});if(passed<total)failures.push({key:active+':Q2_CHROMIUM_CHECKS',suite:active,kind:'chromium-summary',passed,total,text:line,...where})}
  if(/ELIFECYCLE|Command failed with exit code|^error: script .* exited with code/i.test(line))diagnostics.push({kind:'command-exit',suite:active,text:line,...where})
 }
 if(!executed.length)errors.push({kind:'no-executed-suite',log})
 return {log,suites,failures,diagnostics,errors,executed,cases:suites.reduce((n,r)=>n+r.passed,0)}
}
export const j16={rule:'J-16',allowed:['B-04','B-05','B-06'],reason:'BACKLOG B-01: same-source environment flake; exact d9da6c3 archive reproduces the same geometry failures.',reevaluate:'After B-01 repair and full pnpm test EXIT 0, remove the exemption and restore literal exit 0.'}
export function isJ16Failure(row){
 if(row.suite!=='scripts/test/story-ui.test.mjs'||row.kind!=='check')return false
 const descriptions={'B-04':'centered <=20%','B-05':'hidden target expands to120 and visible','B-06':'A timeline B viewport switches then focuses'}
 return !!row.caseId&&row.text.replace(/^FAIL\s+B-?0?[456]\s+/,'').startsWith(descriptions[row.caseId]??'\u0000')
}
export function compareLogs(previous,primary,remaining=null,isolated=null){
 const selected=[primary,...(remaining?[remaining]:[])],current=selected.flatMap(p=>p.suites),errors=selected.flatMap(p=>p.errors)
 const grouped=new Map();for(const row of current){if(grouped.has(row.id))errors.push({kind:'duplicate-suite-summary',id:row.id});else grouped.set(row.id,row)}
 const differences=previous.suites.flatMap(before=>{const after=grouped.get(before.id);return !after||after.total<before.total||after.passed<before.passed?[{before,after:after??null}]:[]})
 const all=[...selected,...(isolated?[isolated]:[])],failures=all.flatMap(p=>p.failures)
 const baselineKeys=new Set(previous.failures.map(r=>r.key))
 const registered=failures.filter(isJ16Failure)
 const explainedChromium=row=>row.kind==='chromium-summary'&&row.suite==='scripts/test/story-ui.test.mjs'&&all.some(p=>p.log===row.log&&p.failures.filter(isJ16Failure).length===row.total-row.passed&&p.failures.filter(r=>r.kind==='check').every(isJ16Failure))
 const newFailures=failures.filter(r=>!baselineKeys.has(r.key)&&!isJ16Failure(r)&&!explainedChromium(r))
 if(isolated)errors.push(...isolated.errors)
 if(!previous.suites.length||previous.errors.length)errors.push({kind:'invalid-baseline',errors:previous.errors})
 return {status:errors.length||differences.length||newFailures.length?'FAIL':'PASS',baselineSuites:previous.suites.length,baselineCases:previous.cases,combinedSuites:current.length,combinedCases:current.reduce((n,r)=>n+r.passed,0),suiteRows:current,perSuiteDifferences:differences,allFailures:failures,registeredFailures:registered,newFailures,errors,j16,isolated:isolated??null}
}
async function main(){
 if(process.argv.length!==3||process.argv[2]!=='--run')throw Error('Explicit --run required; this command launches tests/build. Import exports for offline parsing.')
 const receipt=path.join(base,'p4-commands.json'),names=['typecheck','full-test','story-ui-isolated','remaining-test','build','audit-check']
 for(const name of names)if(fs.existsSync(path.join(base,'p4-'+name+'.log')))throw Error('Preserve previous evidence: p4-'+name+'.log')
 let plan=null
 if(fs.existsSync(receipt)){plan=JSON.parse(fs.readFileSync(receipt,'utf8'));if((plan.commands??[]).some(c=>c.exit!==undefined||c.started))throw Error('Preserve completed command receipt')}
 const baselineBefore=Object.fromEntries(Object.keys(immutableBaseline).map(f=>[f,hash(path.join(base,f))]))
 if(hashDifferences(immutableBaseline,baselineBefore).length)throw Error('Immutable P0 baseline differs from reviewed bytes')
 const before=sourceHashes(),probes=probeHashes(),commands=[],env={...process.env};delete env.ELECTRON_RUN_AS_NODE
 const state={schemaVersion:2,plan,head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),node:process.version,sourceHashes:before,probeHashes:probes,baselineHashes:baselineBefore,commands}
 const save=()=>fs.writeFileSync(receipt,JSON.stringify(state,null,2)+'\n')
 const run=async(name,command)=>{
  const log=path.join(base,'p4-'+name+'.log'),fd=fs.openSync(log,'wx'),started=new Date().toISOString()
  let result
  try{result=await new Promise(resolve=>{const child=spawn(command,{cwd:root,env,shell:true,stdio:['ignore',fd,fd]});child.once('error',e=>resolve({code:null,signal:null,error:String(e)}));child.once('close',(code,signal)=>resolve({code,signal}))})}finally{fs.closeSync(fd)}
  const entry={name,command,log:path.basename(log),started,finished:new Date().toISOString(),exit:result.code,signal:result.signal,error:result.error??null,logSha256:hash(log)};commands.push(entry);save();console.log(JSON.stringify(entry));return entry
 }
 save()
 await run('typecheck','pnpm typecheck')
 const test=await run('full-test','pnpm test')
 if(test.exit!==0){
  // Diagnostics continue after any failure; this never changes the raw exit.
  await run('story-ui-isolated','pnpm test:story-ui')
  const scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts,chain=scripts.test.split(/\s*&&\s*/),marker=chain.findIndex(s=>/^pnpm (?:run )?test:story-ui$/.test(s))
  if(marker<0||marker===chain.length-1)throw Error('Missing nonempty remaining chain after story-ui')
  await run('remaining-test',chain.slice(marker+1).join(' && '))
 }
 await run('build','pnpm build')
 await run('audit-check','node scripts/phone/audit-channels.mjs --check')
 state.sourceChangesDuringCommands=hashDifferences(before,sourceHashes());state.sourceStableDuringRun=!state.sourceChangesDuringCommands.length
 state.probeChangesDuringCommands=hashDifferences(probes,probeHashes());state.probeStableDuringRun=!state.probeChangesDuringCommands.length
 state.baselineChangesDuringCommands=hashDifferences(baselineBefore,Object.fromEntries(Object.keys(immutableBaseline).map(f=>[f,hash(path.join(base,f))])))
 state.rawNonzeroCommands=commands.filter(c=>c.exit!==0||c.signal||c.error)
 state.rawStatus=state.rawNonzeroCommands.length?'FAIL':'PASS'
 state.status=state.rawStatus==='PASS'&&state.sourceStableDuringRun&&state.probeStableDuringRun&&!state.baselineChangesDuringCommands.length?'PASS':'FAIL'
 state.policy='Every nonzero/null/signal/error remains a raw failure. J-16 interpretation belongs to finalizer; H-10 remains pending.'
 save();process.exitCode=state.status==='PASS'?0:1
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))await main()
