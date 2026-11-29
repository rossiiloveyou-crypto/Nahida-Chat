#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import {spawn,execFileSync} from 'node:child_process'
import {root,base,hash,sourceHashes,parseLog,compareLogs,immutableBaseline} from './verify-phase4.mjs'
const before=sourceHashes(),commands=[],env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const baselineHashes=Object.fromEntries(Object.keys(immutableBaseline).map(f=>[f,hash(path.join(base,f))]))
if(JSON.stringify(baselineHashes)!==JSON.stringify(immutableBaseline))throw Error('Immutable baseline mismatch')
const run=async(name,command)=>{
 const log=path.join(base,'p43-'+name+'.log');if(fs.existsSync(log))fs.copyFileSync(log,log+'.attempt-'+Date.now(),fs.constants.COPYFILE_EXCL)
 const fd=fs.openSync(log,'w'),started=new Date().toISOString()
 const exit=await new Promise(resolve=>{const c=spawn(command,{cwd:root,env,shell:true,stdio:['ignore',fd,fd]});c.once('error',e=>resolve({code:null,error:e.message}));c.once('close',(code,signal)=>resolve({code,signal}))});fs.closeSync(fd)
 const row={name,command,started,finished:new Date().toISOString(),...exit,log:path.basename(log),sha256:hash(log)};commands.push(row);console.log(JSON.stringify(row));return row
}
await run('typecheck','pnpm typecheck')
const primary=await run('full-test','pnpm test')
if(primary.code!==0){await run('story-ui-isolated','pnpm test:story-ui');const chain=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts.test.split(/\s*&&\s*/);const i=chain.findIndex(s=>s==='pnpm run test:story-ui');if(i<0)throw Error('Unknown test chain');await run('remaining-test',chain.slice(i+1).join(' && '))}
if(!process.argv.includes('--skip-build'))await run('build','pnpm build')
await run('audit-check','node scripts/phone/audit-channels.mjs --check')
const parsed=name=>{const c=commands.find(c=>c.name===name);return c?parseLog(fs.readFileSync(path.join(base,c.log),'utf8'),c.log):null}
const comparison=compareLogs(parseLog(fs.readFileSync(path.join(base,'p0-full-test.log'),'utf8'),'p0-full-test.log'),parsed('full-test'),parsed('remaining-test'),parsed('story-ui-isolated'))
const after=sourceHashes(),sourceChanges=Object.keys({...before,...after}).filter(k=>before[k]!==after[k])
const baselineStable=Object.entries(immutableBaseline).every(([f,h])=>hash(path.join(base,f))===h)
const otherFailures=commands.filter(c=>!['full-test','story-ui-isolated'].includes(c.name)&&c.code!==0)
const status=comparison.status==='PASS'&&baselineStable&&!sourceChanges.length&&!otherFailures.length?'PASS':'FAIL'
const receipt={status,head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),node:process.version,commands,comparison,baselineHashes,baselineStable,sourceChanges,sourceHashes:before,rawFullTestExit:primary.code}
fs.writeFileSync(path.join(base,'p43-commands.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({status,rawFullTestExit:primary.code,comparison:comparison.status,sourceChanges}));process.exitCode=status==='PASS'?0:1
