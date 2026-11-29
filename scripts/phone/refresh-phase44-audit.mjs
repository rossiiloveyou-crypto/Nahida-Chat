import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
const base=path.resolve('../DOC/agent--ST桥接重构/task-手机连接/baseline')
const file=path.join(base,'p0-channels-matrix.json')
const previous=process.argv.find(x=>x.startsWith('--previous='))?.slice(11)
const before=JSON.parse(fs.readFileSync(previous||file,'utf8'))
if(!previous)execFileSync(process.execPath,['scripts/phone/audit-channels.mjs','--refresh'],{stdio:'inherit'})
const after=JSON.parse(fs.readFileSync(file,'utf8'))
const changedKeys=Object.keys({...before,...after}).filter(k=>JSON.stringify(before[k])!==JSON.stringify(after[k]))
const fieldChanges=[]
const canonical=m=>({...m,sourceHashes:undefined,head:undefined,channels:m.channels.map(row=>{
 if(!['phone:status','phone:control'].includes(row.channel))return row
 const fields=row.returnFields.map(({line,...field})=>field)
 const local=fields.filter(f=>f.path==='localUrl')
 if(m===after){assert.equal(local.length,1);assert.equal(local[0].type,'string | null')}
 else assert.equal(local.length,0)
 fieldChanges.push({channel:row.channel,side:m===after?'after':'before',fields})
 return {...row,returnFields:fields.filter(f=>f.path!=='localUrl')}
})})
assert.deepEqual(canonical(after),canonical(before),'Only localUrl return-field addition and source locations may change')
const result={status:'PASS',changedKeys,allowedChange:'phone:status/control returnFields add localUrl:string|null; shared source line shifts',fieldChanges,previous:previous||'pre-refresh matrix',countsUnchanged:JSON.stringify(before.counts)===JSON.stringify(after.counts)}
const receipt=path.join(base,'p44-audit-refresh.json')
if(fs.existsSync(receipt))fs.copyFileSync(receipt,receipt+'.attempt-'+Date.now(),fs.constants.COPYFILE_EXCL)
fs.writeFileSync(receipt,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,changedKeys,countsUnchanged:result.countsUnchanged}))
