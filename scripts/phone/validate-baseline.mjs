#!/usr/bin/env node
/** BASE-01/02 and per-suite comparison. --self-test uses a disposable git repo only. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接')
const scope=['src','scripts/test','package.json','pnpm-lock.yaml']
const git=(cwd,args)=>spawnSync('git',args,{cwd,encoding:'utf8'})
function freshness(cwd,head){
 const exists=git(cwd,['cat-file','-e',head+'^{commit}']).status===0
 const ancestor=exists&&git(cwd,['merge-base','--is-ancestor',head,'HEAD']).status===0
 const commits=git(cwd,['log','--oneline',head+'..HEAD','--',...scope])
 const dirty=git(cwd,['status','--porcelain','--',...scope])
 return {BASE01:exists&&ancestor,BASE02:exists&&ancestor&&commits.status===0&&dirty.status===0&&!commits.stdout.trim()&&!dirty.stdout.trim(),exists,ancestor,committed:commits.stdout.trim(),dirty:dirty.stdout.trim()}
}
function parseLog(text){
 let active='unknown',index=0;const suites=[],failures=[]
 for(const raw of text.replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/)){
  const command=raw.match(/(?:^\$ |^> |^\s*)(?:env\s+\S+\s+)?node\s+(scripts\/test\/\S+?\.mjs)\b/)
  if(command){active=command[1];index=0}
  const summary=raw.trim().match(/(?:^|[：:]\s*)共\s*(\d+)\s*项\s*(?:[，,]\s*通过\s*(\d+)\s*项|通过)/)
  if(summary){const total=Number(summary[1]),passed=Number(summary[2]??summary[1]);suites.push({id:active+'#'+(++index),total,passed});if(total!==passed)failures.push(active+': '+raw.trim())}
  if(/^\s*(?:FAIL\b|✗|×|not ok\b)/.test(raw))failures.push(active+': '+raw.trim())
 }
 return {suites,cases:suites.reduce((n,s)=>n+s.passed,0),failures}
}
function compare(old,current){
 const after=new Map(current.suites.map(s=>[s.id,s]))
 return old.suites.flatMap(s=>{const n=after.get(s.id);return !n||n.total<s.total||n.passed<s.passed?[{id:s.id,before:s,after:n??null}]:[]})
}
const baselineText=fs.readFileSync(path.join(base,'BASELINE.txt'),'utf8')
const baseline=Object.fromEntries(baselineText.split(/\r?\n/).filter(l=>/^\w+=/.test(l)).map(l=>{const i=l.indexOf('=');return[l.slice(0,i),l.slice(i+1)]}))
if(process.argv.includes('--self-test')){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nc-baseline-controls-')),cases=[]
 const command=(...args)=>{const r=git(dir,args);if(r.status!==0)throw new Error(r.stderr);return r.stdout.trim()}
 const expect=(name,head,want)=>{const got=freshness(dir,head);assert.deepEqual([got.BASE01,got.BASE02],want,name);cases.push({name,expected:want,observed:[got.BASE01,got.BASE02]})}
 try {
  command('init','-q');command('config','user.name','Fixture');command('config','user.email','fixture@example.test')
  fs.mkdirSync(path.join(dir,'src'));fs.writeFileSync(path.join(dir,'src/a.ts'),'export const value=1\n');command('add','.');command('commit','-qm','fixture baseline')
  const head=command('rev-parse','HEAD');expect('clean',head,[true,true])
  fs.writeFileSync(path.join(dir,'notes.txt'),'unrelated');expect('unrelated file',head,[true,true]);fs.unlinkSync(path.join(dir,'notes.txt'))
  fs.appendFileSync(path.join(dir,'src/a.ts'),'// changed\n');expect('uncommitted modification',head,[true,false]);command('restore','src/a.ts')
  fs.writeFileSync(path.join(dir,'src/new.ts'),'export {}');expect('untracked source',head,[true,false]);fs.unlinkSync(path.join(dir,'src/new.ts'))
  fs.unlinkSync(path.join(dir,'src/a.ts'));expect('uncommitted deletion',head,[true,false]);command('restore','src/a.ts')
  fs.appendFileSync(path.join(dir,'src/a.ts'),'// committed\n');command('add','.');command('commit','-qm','fixture source change');expect('committed source change',head,[true,false])
  const future=command('rev-parse','HEAD');command('checkout','-q',head);expect('baseline ahead of HEAD',future,[false,false]);expect('nonexistent baseline','0000000000000000000000000000000000000000',[false,false])
  const sample=parseLog('$ node scripts/test/a.mjs\n共 3 项，通过 3 项\n$ node scripts/test/b.mjs\n共 2 项通过\n')
  assert.equal(sample.suites.length,2);assert.equal(sample.cases,5)
  const prefixed=parseLog('$ node scripts/test/p49-recall.test.mjs\nP4.9 recall settings: 共 26 项，通过 26 项，失败 0 项，跳过 0 项');assert.equal(prefixed.suites.length,1);assert.equal(prefixed.cases,26)
  assert.ok(compare(sample,parseLog('$ node scripts/test/a.mjs\n共 2 项，通过 2 项\n')).length)
  const bad=parseLog('$ node scripts/test/a.mjs\nFAIL sentinel\n共 3 项，通过 2 项\n');assert.ok(bad.failures.length)
  console.log(JSON.stringify({status:'PASS',scope:'disposable fixture only; no project commits',freshnessCases:cases,logControls:['prefixed summary format','both summary formats','removed suite detected','reduced case count detected','failure detected']},null,2))
 }finally{fs.rmSync(dir,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
}else{
 const prior=parseLog(fs.readFileSync(path.join(base,'baseline/p0-full-test.log'),'utf8'))
 const current=parseLog(fs.readFileSync(path.join(base,'baseline/p0-full-test-v2.log'),'utf8'))
 const receipt=JSON.parse(fs.readFileSync(path.join(base,'baseline/p0-full-test-v2.exit.json'),'utf8'))
 const fresh=freshness(root,baseline.head),differences=compare(prior,current)
 const newFailures=current.failures.filter(f=>!prior.failures.includes(f))
 const pass=fresh.BASE01&&fresh.BASE02&&receipt.exit===Number(baseline.exit)&&current.suites.length>=Number(baseline.suites)&&current.cases>=Number(baseline.cases)&&differences.length===0&&newFailures.length===0
 const result={status:pass?'PASS':'FAIL',baseline:{head:baseline.head,suites:Number(baseline.suites),cases:Number(baseline.cases),exit:Number(baseline.exit)},prior:{suites:prior.suites.length,cases:prior.cases},current:{suites:current.suites.length,cases:current.cases,exit:receipt.exit},freshness:fresh,differences,newFailures,suiteRows:current.suites}
 if(process.argv.includes('--write')){const dest=path.join(base,'baseline/p0-v3-validation.json');if(fs.existsSync(dest))throw new Error('Preserve prior validation');fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n',{flag:'wx'})}
 console.log(JSON.stringify({...result,suiteRows:undefined},null,2));process.exitCode=pass?0:1
}
