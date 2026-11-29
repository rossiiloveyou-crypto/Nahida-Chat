import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {root,base,hash,parseLog} from './verify-phase4.mjs'
const scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts
const chain=scripts.test.split(/\s*&&\s*/),marker=chain.findIndex(c=>c==='pnpm run test:p49-story-entry');if(marker<0)throw Error('Missing tail marker')
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const file=path.join(base,'p44-after-p49.log'),fd=fs.openSync(file,'w'),started=new Date().toISOString()
const result=spawnSync(chain.slice(marker+1).join(' && '),{cwd:root,env,shell:true,stdio:['ignore',fd,fd]});fs.closeSync(fd)
const parsed=parseLog(fs.readFileSync(file,'utf8'),path.basename(file));const receipt={exit:result.status,signal:result.signal,started,finished:new Date().toISOString(),log:path.basename(file),sha256:hash(file),executed:parsed.executed,failures:parsed.failures}
fs.writeFileSync(path.join(base,'p44-after-p49.json'),JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify(receipt));process.exitCode=result.status??1
