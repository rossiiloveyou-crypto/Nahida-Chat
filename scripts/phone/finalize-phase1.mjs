#!/usr/bin/env node
/** Read-only acceptance checks, then one P1 receipt. Never edits the P0 numeric baseline. */
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const load=file=>JSON.parse(fs.readFileSync(path.join(base,file),'utf8'))
const verification=load('p1-verification.json'),probe=load('p1-server-probe.json'),electron=load('p1-electron-registry.json')
for(const result of [verification,probe,electron])assert.equal(result.status,'PASS')
assert.equal(verification.sourceStableDuringRun,true);assert.deepEqual(verification.comparison.differences,[]);assert.deepEqual(verification.comparison.newFailures,[])
for(const [file,hash]of Object.entries({...verification.sourceHashes,...probe.sourceHashes}))assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex'),hash,'source drift: '+file)
const commands=[]
for(const [script,args]of [['audit-channels.mjs',['--check']],['gen-whitelist.mjs',['--check']]]){
 const result=spawnSync(process.execPath,[path.join(root,'scripts/phone',script),...args],{cwd:root,encoding:'utf8',maxBuffer:4*1024*1024})
 assert.equal(result.status,0,result.stdout+result.stderr);commands.push({command:'node scripts/phone/'+script+' '+args.join(' '),exit:result.status})
}
const before='phone-off.20261129T004226Z.before.txt',after='phone-off.20261129T011103Z.before.txt'
const old=load(before),current=load(after),desktopDiff=[]
for(const key of old.comparison.unchangedFields){
 const get=(value,key)=>key.split('.').reduce((node,part)=>node[part],value)
 const expected=key==='desktop.apiFunctionCount'?get(old,key)+2:get(old,key)
 try{assert.deepEqual(get(current,key),expected)}catch{desktopDiff.push({key,expected,actual:get(current,key)})}
}
assert.deepEqual(desktopDiff,[]);assert.equal(current.phoneEnabled,false);assert.equal(current.phoneImplementationPresent,true)
const matrix=load('p0-channels-matrix.json')
const artifacts=['out/main/index.js','out/preload/index.js','out/renderer/index.html'].map(file=>({file,sha256:createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')}))
const result={schemaVersion:1,status:'PASS',recorded:new Date().toISOString(),head:verification.head,scope:'P1 machine acceptance only; author review and future true-phone checks remain separate',checks:{'A-01':'PASS isolated default-disabled service/no new listeners','A-02':'PASS fixed unauthorized body incl revoked token','A-03':'PASS all nonallowed categories, zero handler calls','A-04':'PASS real handler session IDs/app metadata','A-05':'PASS full JSON scan and scoped sanitization','A-06':'PASS public static bootstrap/MIME/traversal','A-07':'PASS TCP rebind and serial cycles','A-08':'PASS round-trip/profile save/disk reload/unavailable ciphertext','A-09':'PASS per-suite pnpm comparison and generated matrix check'},commands,desktopComparison:{before,after,differences:desktopDiff,intentional:['desktop.apiFunctionCount adds exactly two phone methods','phoneImplementationPresent false to true','settings.phone defaults added'],notCompared:['deltaCount is timing-dependent','sourceHashes and contract counts intentionally changed']},artifacts,probe:'p1-server-probe.json',electron:'p1-electron-registry.json',verification:'p1-verification.json',untested:['true-phone UI and browser shim','SSE/phone streaming','public tunnel','destructive source rollback in the primary worktree'],gitCommitCreated:false}
fs.writeFileSync(path.join(base,'p1-acceptance.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2))
