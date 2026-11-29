#!/usr/bin/env node
/** Supplemental boundary probes: virtual clock token TTL + real hub + browser shim fake network. */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { EventEmitter } from 'node:events'
const require=createRequire(import.meta.url)
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const evidence=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p3-contract-'))
const esbuild=require(path.join(root,'node_modules/.pnpm',fs.readdirSync(path.join(root,'node_modules/.pnpm')).find(n=>n.startsWith('esbuild@')),'node_modules/esbuild'))
const rows=[]
const bundle=async file=>(await esbuild.build({entryPoints:[path.join(root,file)],bundle:true,platform:'node',format:'cjs',external:['electron'],alias:{'@shared':path.join(root,'src/shared')},write:false,logLevel:'silent'})).outputFiles[0].text
const load=async(file,extra={})=>{const module={exports:{}};vm.runInNewContext(await bundle(file),{require,module,exports:module.exports,Buffer,URLSearchParams,...extra});return module.exports}
const check=async(id,work)=>{await work();rows.push({id,status:'PASS'})}
try{
 let now=1000
 const {PhoneTokenStore}=await load('src/main/features/phone/token.ts')
 const tokens=new PhoneTokenStore(path.join(temp,'devices.json'),()=>now)
 const device=tokens.pair(tokens.pairing().pairingCode,'fixture')
 await check('ticket-60s-one-use-and-bound-device',async()=>{
  const first=tokens.issueTicket(device.device.id)
  assert.equal(first.expiresAt,now+60000);assert.notEqual(first.ticket,device.token)
  assert.equal(tokens.consumeTicket(first.ticket).id,device.device.id);assert.equal(tokens.consumeTicket(first.ticket),null)
  const second=tokens.issueTicket(device.device.id);now+=60000;assert.equal(tokens.consumeTicket(second.ticket),null)
  assert.equal(tokens.consumeTicket(device.token),null)
 })
 const intervals=new Set()
 const {PhoneSse}=await load('src/main/features/phone/sse.ts',{setInterval:handler=>{intervals.add(handler);return{unref(){},handler}},clearInterval:timer=>intervals.delete(timer.handler)})
 const hub=new PhoneSse()
 class Response extends EventEmitter{
  destroyed=false;writableEnded=false;writableLength=0;frames=[];socket={setTimeout(){}}
  writeHead(status,headers){this.status=status;this.headers=headers}flushHeaders(){}
  write(frame){this.frames.push(frame);return true}end(){this.writableEnded=true;this.emit('close')}destroy(){this.destroyed=true;this.emit('close')}
 }
 await check('hub-cap-heartbeat-whitelist-backpressure-cleanup',async()=>{
  const one=new Response(),two=new Response(),three=new Response()
  hub.open(device.device.id,one);hub.open(device.device.id,two);hub.open(device.device.id,three)
  assert.equal(one.writableEnded,true);assert.equal(hub.size,2);assert.equal(intervals.size,2)
  assert.equal(two.headers['X-Accel-Buffering'],'no')
  for(const heartbeat of intervals)heartbeat()
  assert.ok(two.frames.some(f=>f.startsWith(': ping')))
  const before=two.frames.length
  hub.publish('settings:get',{value:'blocked'});hub.publish('chat:delta',{delta:'missing ownership'})
  assert.equal(two.frames.length,before)
  hub.publish('chat:delta',{sessionId:'A',messageId:'M',delta:'fragment'})
  assert.equal(two.frames.length,before+1)
  hub.publish('qq:event',{id:'global'})
  assert.ok(two.frames.at(-1).includes('global'))
  two.writableLength=1024*1024;hub.publish('chat:done',{sessionId:'A',content:'complete'})
  assert.equal(two.destroyed,true);assert.equal(hub.size,1)
  hub.disconnect();assert.equal(three.writableEnded,true);assert.equal(hub.size,0);assert.equal(intervals.size,0)
 })
 await check('revoke-and-rotate-invalidate-tickets-and-live-streams',async()=>{
  const remove=tokens.onInvalidate(id=>hub.disconnect(id))
  const t=tokens.issueTicket(device.device.id),r=new Response();hub.open(device.device.id,r)
  tokens.revoke(device.device.id);assert.equal(r.writableEnded,true);assert.equal(tokens.consumeTicket(t.ticket),null)
  const next=tokens.pair(tokens.pairing().pairingCode,'next'),nextTicket=tokens.issueTicket(next.device.id),nextResponse=new Response()
  hub.open(next.device.id,nextResponse);tokens.rotateTokens()
  assert.equal(nextResponse.writableEnded,true);assert.equal(tokens.consumeTicket(nextTicket.ticket),null);assert.equal(tokens.authenticate(next.token),null)
  remove()
 })
 const storage=new Map([['nc.phone.token','a'.repeat(64)]]),timers=new Map(),sources=[],requests=[],delays=[]
 let id=0,ticketStatus=200,unauthorized=0
 class EventSource{
  readyState=0
  constructor(url){this.url=url;sources.push(this)}
  close(){this.readyState=2}
  open(){this.readyState=1;this.onopen?.()}
  message(channel,payload){this.onmessage?.({data:JSON.stringify({channel,payload})})}
  fail(){this.onerror?.()}
 }
 const window={sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},matchMedia:()=>({matches:false}),EventSource,addEventListener(){},fetch:async(url,opts)=>{
  requests.push({url,opts})
  if(url==='/api/ticket')return{status:ticketStatus,ok:ticketStatus===200,json:async()=>({ticket:'b'.repeat(64)})}
  return{status:200,ok:true,json:async()=>null}
 }}
 const shim=await load('src/renderer/src/phone/nahida-web.ts',{window,setTimeout:(fn,ms)=>{const key=++id;timers.set(key,{fn,ms});return key},clearTimeout:key=>timers.delete(key)})
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve()}
 const fireRetry=async()=>{const entry=[...timers].find(([,v])=>v.ms!==10000);assert.ok(entry);timers.delete(entry[0]);delays.push(entry[1].ms);entry[1].fn();await flush()}
 const api=shim.createWebNahidaApi(()=>unauthorized++)
 await check('shim-lazy-shared-connection-idempotent-unsubscribe',async()=>{
  assert.equal(sources.length,0)
  let seen=0
  const un1=api.chat.onDelta(()=>{throw Error('fixture subscriber')}),un2=api.chat.onDelta(()=>seen++)
  await flush();assert.equal(sources.length,1);assert.equal(requests.filter(r=>r.url==='/api/ticket').length,1)
  sources[0].open();await flush();sources[0].message('chat:delta',{sessionId:'A',delta:'x'})
  assert.equal(seen,1);un1();un1();assert.equal(sources[0].readyState,1)
  un2();un2();assert.equal(sources[0].readyState,2);assert.equal(timers.size,0)
 })
 await check('shim-fresh-ticket-retry-exponential-cap-and-403-pairing',async()=>{
  const off=api.qq.onEvent(()=>{});await flush()
  const first=sources.at(-1);first.open();await flush();first.fail()
  assert.equal(first.readyState,2)
  for(let i=0;i<7;i++){await fireRetry();sources.at(-1).fail();await flush()}
  assert.deepEqual(delays,[1000,2000,4000,8000,16000,30000,30000])
  assert.equal(requests.filter(r=>r.url==='/api/ticket').length,sources.length)
  ticketStatus=403;await fireRetry();assert.equal(unauthorized,1);assert.equal(storage.has('nc.phone.token'),false)
  off();assert.equal(timers.size,0)
 })
 await check('shim-awaits-open-before-chat-send-and-401-pairing',async()=>{
  storage.set('nc.phone.token','c'.repeat(64));ticketStatus=200
  const second=shim.createWebNahidaApi(()=>unauthorized++),off=second.chat.onDone(()=>{})
  await flush();const before=requests.filter(r=>r.url==='/api/invoke').length
  const send=second.chat.send({sessionId:'A',content:'hello'});await flush()
  assert.equal(requests.filter(r=>r.url==='/api/invoke').length,before)
  sources.at(-1).open();await send
  assert.equal(requests.filter(r=>r.url==='/api/invoke').length,before+1)
  sources.at(-1).fail();ticketStatus=401;await fireRetry()
  assert.equal(unauthorized,2);assert.equal(storage.has('nc.phone.token'),false);off()
 })
 const result={status:'PASS',recorded:new Date().toISOString(),scope:'supplemental virtual clock/transport boundary tests; real Chromium separately in p3-stream.json',rows}
 const dest=path.join(evidence,'p3-contract.json')
 if(fs.existsSync(dest))fs.copyFileSync(dest,dest+'.attempt-'+Date.now(),fs.constants.COPYFILE_EXCL)
 fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2))
}finally{fs.rmSync(temp,{recursive:true,force:true})}
