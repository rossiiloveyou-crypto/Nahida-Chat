#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, execFileSync } from 'node:child_process'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const log=path.join(base,'p0-full-test-v2.log'),receipt=path.join(base,'p0-full-test-v2.exit.json')
if(fs.existsSync(log)||fs.existsSync(receipt))throw new Error('Preserve existing full-test evidence; choose an explicitly reviewed new run.')
const fd=fs.openSync(log,'wx'),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const started=new Date().toISOString()
const child=spawn('pnpm test',{cwd:root,env,shell:true,stdio:['ignore',fd,fd]})
const exit=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}))})
fs.closeSync(fd)
const result={command:'env -u ELECTRON_RUN_AS_NODE pnpm test',head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),node:process.version,started,finished:new Date().toISOString(),exit:exit.code,signal:exit.signal,log:path.basename(log)}
fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify(result,null,2));process.exitCode=exit.code??1
