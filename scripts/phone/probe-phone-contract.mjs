#!/usr/bin/env node
/** Exhaustive transport-contract check; no real business handler executes in this supplemental probe. */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const evidence = path.resolve(root, '../DOC/agent--ST桥接重构/task-手机连接/baseline')
const esbuild = require(path.join(root, 'node_modules/.pnpm', fs.readdirSync(path.join(root, 'node_modules/.pnpm')).find(n => n.startsWith('esbuild@')), 'node_modules/esbuild'))
const bundle = async file => (await esbuild.build({entryPoints:[path.join(root,file)],bundle:true,platform:'browser',format:'cjs',external:['electron'],alias:{'@shared':path.join(root,'src/shared')},write:false,logLevel:'silent'})).outputFiles[0].text
let desktop, desktopCall, webCall, cleared=0
const subscriptions=[]
const electron={contextBridge:{exposeInMainWorld:(_,api)=>{desktop=api}},ipcRenderer:{invoke:async(channel,...args)=>{desktopCall={channel,args};return null},on:(channel,listener)=>subscriptions.push({channel,listener}),off:()=>{}}}
vm.runInNewContext(await bundle('src/preload/index.ts'),{require:()=>electron,process:{argv:[]},exports:{}})
const storage=new Map([['nc.phone.token','a'.repeat(64)]])
const window={sessionStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},matchMedia:()=>({matches:false}),fetch:async(url,options)=>{assert.equal(url,'/api/invoke');assert.equal(options.headers.Authorization,'Bearer '+'a'.repeat(64));assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');webCall=JSON.parse(options.body);return {status:200,ok:true,json:async()=>null}}}
const module={exports:{}}
vm.runInNewContext(await bundle('src/renderer/src/phone/nahida-web.ts'),{module,exports:module.exports,window,URLSearchParams})
const api=module.exports.createWebNahidaApi(()=>cleared++)
const matrix=JSON.parse(fs.readFileSync(path.join(evidence,'p0-channels-matrix.json'),'utf8')).channels
const rows=[]
const walk=async(left,right,prefix='')=>{
 assert.deepEqual(Object.keys(right).sort(),Object.keys(left).sort())
 for(const [name,method] of Object.entries(left)){
  const key=prefix?prefix+'.'+name:name
  if(typeof method==='object'){await walk(method,right[name],key);continue}
  if(typeof method!=='function'){assert.equal(right[name],method);continue}
  desktopCall=null;webCall=null
  if(name.startsWith('on')){
   const before=subscriptions.length
   const d=method(()=>{}),w=right[name](()=>{throw Error('Unexpected P2 event')})
   assert.equal(typeof d,'function');assert.equal(typeof w,'function');d();w();w()
   const channel=subscriptions[before].channel
   assert.equal(matrix.find(row=>row.channel===channel)?.direction,'push')
   rows.push({method:key,channel,direction:'push',emptyUnsubscribe:true})
  }else{
   const args=['sample-1',{sample:2},'sample-3',4]
   await method(...args);await right[name](...args)
   assert.equal(JSON.stringify(webCall),JSON.stringify(desktopCall),key)
   assert.equal(matrix.find(row=>row.channel===webCall.channel)?.direction,'invoke')
   rows.push({method:key,channel:webCall.channel,direction:'invoke',argumentsEqual:true})
  }
 }
}
await walk(desktop,api)
assert.equal(cleared,0)
assert.deepEqual(JSON.parse(JSON.stringify(window.__ncPhone)),{transport:'http',streaming:false})
assert.equal(rows.filter(r=>r.direction==='push').length,9)
assert.equal(rows.filter(r=>r.direction==='invoke').length,matrix.filter(r=>r.direction==='invoke').length)
const result={status:'PASS',coverage:'Every preload method executed against supplemental transport recorders, including wrapper arguments; real HTTP/Chromium evidence is separate p2-ui.json.',rows}
fs.writeFileSync(path.join(evidence,'p2-contract.json'),JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify({status:result.status,invoke:rows.filter(r=>r.direction==='invoke').length,push:rows.filter(r=>r.direction==='push').length}))
