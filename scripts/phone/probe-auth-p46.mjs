#!/usr/bin/env node
/** P1 real handlers + real TCP HTTP + real settings disk. Never opens the live userData. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawnSync, execFileSync } from 'node:child_process'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const evidence=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const require=createRequire(import.meta.url)
const worker=process.argv.indexOf('--worker')
if(worker<0){
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-phone-p46-'))
 try {
  const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker',temp],{cwd:root,env:process.env,encoding:'utf8',maxBuffer:8*1024*1024})
  process.stdout.write(result.stdout??'');process.stderr.write(result.stderr??'');process.exitCode=result.status??1
 } finally {fs.rmSync(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
} else await run(path.resolve(process.argv[worker+1]))
async function run(temp){
 assert.equal(path.dirname(temp),path.resolve(os.tmpdir()));assert.ok(path.basename(temp).startsWith('nc-phone-p46-'))
 const userData=path.join(temp,'userData');fs.mkdirSync(userData)
 const results=[]
 const check=async(id,work)=>{await work();results.push({id,status:'PASS'});console.log('PASS '+id)}
 const pnpm=path.join(root,'node_modules/.pnpm')
 const esbuild=require(path.join(pnpm,fs.readdirSync(pnpm).find(n=>n.startsWith('esbuild@')),'node_modules/esbuild/lib/main.js'))
 const source=file=>path.join(root,file).replaceAll('\\','/')
 const entry=path.join(temp,'entry.ts'),bundle=path.join(temp,'bundle.cjs')
 const exports={
  'src/main/ipc/index.ts':['registerIpcHandlers'],
  'src/main/features/phone/registry.ts':['registry','dispatch','installPhoneRegistry'],
  'src/main/features/phone/service.ts':['PhoneService','phoneService'],
  'src/main/features/phone/server.ts':['PhoneServer'],
  'src/main/features/phone/token.ts':['PhoneTokenStore'],
  'src/main/features/phone/sanitize.ts':['sanitizeResponse','protectPhoneInput'],
  'src/main/features/phone/whitelist.generated.ts':['allowed','pending','special','denied','secretChannels'],
  'src/main/features/settings/settingsStore.ts':['settingsStore','SettingsStore'],
  'src/main/features/chat/chatService.ts':['chatService'],
  'src/shared/ipc.ts':['IPC']
 }
 fs.writeFileSync(entry,Object.entries(exports).map(([file,names])=>'export { '+names.join(', ')+' } from '+JSON.stringify(source(file))).join('\n'))
 await esbuild.build({entryPoints:[entry],outfile:bundle,bundle:true,platform:'node',format:'cjs',external:['electron'],alias:{'@shared':path.join(root,'src/shared')},logLevel:'silent'})
 const registered=new Map(),calls=new Map(),quit=[]
 const ipcMain={handle(channel,listener){if(registered.has(channel))throw new Error('duplicate');registered.set(channel,listener)},removeHandler(channel){registered.delete(channel)},on(){}}
 const electron={app:{getPath:()=>userData,getAppPath:()=>root,getName:()=>'Nahida Chat',getVersion:()=>'1.3.0',isPackaged:false,on:(event,listener)=>quit.push({event,listener}),whenReady:async()=>{}},ipcMain,
  safeStorage:{isEncryptionAvailable:()=>true,encryptString:key=>Buffer.from('fixture:'+key),decryptString:bytes=>{const text=bytes.toString();if(!text.startsWith('fixture:'))throw new Error('fixture decrypt');return text.slice(8)}},
  shell:{openPath:async()=>'',openExternal:async()=>''},dialog:{showOpenDialog:async()=>({canceled:true,filePaths:[]})},BrowserWindow:{fromWebContents:()=>null,getAllWindows:()=>[]},nativeTheme:{shouldUseDarkColors:false,themeSource:'system',on:()=>{}}}
 const Module=require('node:module'),load=Module._load
 let mod
 try {Module._load=function(name,...args){return name==='electron'?electron:load.call(this,name,...args)};mod=require(bundle)}finally{Module._load=load}
 const {registry,dispatch,installPhoneRegistry,PhoneServer,PhoneService,PhoneTokenStore,settingsStore,SettingsStore,chatService,IPC}=mod
 // Seed only isolated files; the fixture secret is never a real provider credential.
 settingsStore.get()
 settingsStore.saveProfile({id:'profile-default',provider:'mock',name:'P1 fixture',baseUrl:'',models:['demo'],defaultModel:'demo',apiKey:'fixture-key-alpha',temperature:0.7})
 const desktopKey=()=>settingsStore.get().modelProfiles.find(p=>p.id==='profile-default').apiKey
 mod.registerIpcHandlers()
 const matrix=JSON.parse(fs.readFileSync(path.join(evidence,'p0-channels-matrix.json'),'utf8'))
 await check('registry identity/count/reentry',async()=>{
  assert.equal(registry.size,registered.size);assert.equal(registry.size,matrix.counts.invoke);assert.ok(registry.size>0)
  for(const [channel,listener]of registered)assert.equal(typeof registry.get(channel),'function')
  const first=ipcMain.handle;installPhoneRegistry();assert.equal(ipcMain.handle,first)
  assert.throws(()=>ipcMain.handle(IPC.appInfo,()=>null));assert.equal(registry.get(IPC.appInfo),registered.get(IPC.appInfo))
  ipcMain.handle('probe:removed',()=>null);ipcMain.removeHandler('probe:removed');assert.equal(registry.has('probe:removed'),false)
  assert.deepEqual([...mod.allowed.keys()],matrix.channels.filter(r=>r.direction==='invoke'&&r.exposure==='是').map(r=>r.channel))
  assert.equal(mod.allowed.has('transfer:import'),false)
 })
 const service=new PhoneService({userData:()=>userData,rendererRoot:()=>path.join(root,'out/renderer'),settings:settingsStore})
 const listen=(server,port)=>new Promise((done,fail)=>{server.once('error',fail);server.listen(port,'0.0.0.0',()=>{server.off('error',fail);done(server.address().port)})})
 const close=server=>new Promise((done,fail)=>server.close(error=>error?fail(error):done()))
 const blocker=http.createServer((_,response)=>response.end('blocker'));await listen(blocker,0)
 const basePort=blocker.address().port
 assert.ok(basePort<65526)
 const request=(port,url,{token,method='GET',body,headers={}}={})=>new Promise((done,fail)=>{
  const data=body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)
  const req=http.request({hostname:'127.0.0.1',port,path:url,method,headers:{Origin:'http://127.0.0.1:'+port,...(token?{Authorization:'Bearer '+token}:{}),...(data===undefined?{}:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)}),...headers}},response=>{let text='';response.setEncoding('utf8');response.on('data',chunk=>text+=chunk);response.on('end',()=>done({status:response.statusCode,headers:response.headers,text,json:()=>JSON.parse(text)}))})
  req.setTimeout(5000,()=>req.destroy(new Error('request timeout')));req.on('error',fail);req.end(data)
 })
 let port,token,device
 const invoke=(channel,args=[],auth=token)=>request(port,'/api/invoke',{method:'POST',token:auth,body:{channel,args}})
 try {
  await check('A-01 default disabled/no sockets/no device store',async()=>{
   const before=process._getActiveHandles().filter(x=>x instanceof http.Server).length
   assert.equal((await service.start()).enabled,false);assert.equal(service.status().port,0);assert.equal(service.status().pairingCode,null)
   assert.equal(process._getActiveHandles().filter(x=>x instanceof http.Server).length,before)
   assert.equal(fs.existsSync(path.join(userData,'phone')),false)
   assert.equal((await dispatch(IPC.phoneStatus,[])).enabled,false)
  })
  const enabled=await service.control({action:'enable',port:basePort});port=enabled.port
  await check('port fallback/status',async()=>{assert.ok(port>basePort&&port<basePort+10);assert.equal(enabled.enabled,true);assert.ok(enabled.urls.every(url=>url.includes(':'+port+'/')));assert.match(enabled.pairingCode,/^\d{6}$/)})
  await check('A-02 unauthenticated invoke zero data',async()=>{
   for(const auth of [undefined,'0000','a'.repeat(64)])for(const url of ['/api/invoke']){const response=await request(port,url,{token:auth,method:url.includes('invoke')?'POST':'GET',body:url.includes('invoke')?{channel:IPC.chatList}:undefined});assert.equal(response.status,401);assert.deepEqual(response.json(),{error:'unauthorized'});assert.doesNotMatch(response.text,/title|sessionId|apiKey/)}
  })
  const paired=await request(port,'/api/pair',{method:'POST',body:{code:enabled.pairingCode,name:'P1 phone'}});assert.equal(paired.status,200)
  ;({token,device}=paired.json())
  await check('pair/token SHA-256 persistence/reload/single use',async()=>{
   assert.match(token,/^[a-f0-9]{64}$/);const disk=fs.readFileSync(path.join(userData,'phone/devices.json'),'utf8');assert.ok(!disk.includes(token));assert.ok(disk.includes(createHash('sha256').update(token).digest('hex')))
   assert.equal(new PhoneTokenStore(path.join(userData,'phone/devices.json')).authenticate(token).id,device.id)
   assert.equal((await request(port,'/api/pair',{method:'POST',body:{code:enabled.pairingCode}})).status,401)
   assert.equal(JSON.stringify(service.status()).includes('tokenHash'),false)
  })
  await check('A-03 rejected matrix channels never invoke handlers',async()=>{
   for(const channel of [...mod.pending.keys(),...mod.special.keys(),...mod.denied.keys(),'probe:unknown']){
    const original=registry.get(channel);registry.set(channel,()=>{calls.set(channel,(calls.get(channel)??0)+1);throw new Error('should not execute')})
    try {const response=await invoke(channel);assert.equal(response.status,403,channel);assert.equal(response.json().error,'unsupported');assert.ok(response.json().reason);assert.equal(calls.get(channel)??0,0)}finally{if(original)registry.set(channel,original);else registry.delete(channel)}
   }
  })
  await check('A-04 real IPC/HTTP session IDs and app metadata match',async()=>{
   chatService.createSession({mode:'chat'});chatService.createSession({mode:'chat'})
   const desktop=await registered.get(IPC.chatList)({});const response=await invoke(IPC.chatList);assert.equal(response.status,200)
   assert.deepEqual(response.json().map(s=>s.id).sort(),desktop.map(s=>s.id).sort())
   const info=(await invoke(IPC.appInfo)).json(),original=await registered.get(IPC.appInfo)({});assert.equal(info.name,original.name);assert.equal(info.version,original.version);assert.equal('userDataPath'in info,false);assert.equal('promptRoot'in info,false)
  })
  const noSecrets=response=>{assert.equal(response.status,200,response.text);assert.doesNotMatch(response.text,/"apiKey":"[^"]+"|apiKeyEnc|fixture-key-/)}
  await check('A-05 response full text scan/settings/profile mutators',async()=>{
   for(const [channel,args]of [[IPC.settingsGet,[]],[IPC.settingsSave,[{userName:'P1'}]],[IPC.modelProfileList,[]],[IPC.modelProfileSetDefault,['profile-default']],[IPC.modelProfileDelete,['absent']]])noSecrets(await invoke(channel,args))
   assert.equal(desktopKey(),'fixture-key-alpha')
   const synthetic={nested:[{apiKey:'fixture-key-beta',apiKeyEnc:'encrypted'}]};assert.deepEqual(mod.sanitizeResponse(IPC.settingsGet,synthetic),{nested:[{apiKey:''}]});assert.equal(mod.sanitizeResponse(IPC.chatList,synthetic),synthetic);assert.equal(synthetic.nested[0].apiKey,'fixture-key-beta')
  })
  await check('A-06 static MIME/no-store/traversal/extension allowlist',async()=>{
   const bootstrap=await request(port,'/');assert.equal(bootstrap.status,200);assert.match(bootstrap.headers['content-type'],/text\/html/);assert.equal(bootstrap.headers['cache-control'],'no-store')
   for(const url of ['/','/assets/'+fs.readdirSync(path.join(root,'out/renderer/assets')).find(file=>file.endsWith('.js'))]){const response=await request(port,url,{token});assert.equal(response.status,200);assert.match(response.headers['content-type'],url==='/'?/text\/html/:/javascript/);assert.equal(response.headers['cache-control'],'no-store')}
   for(const url of ['/../src/main/index.ts','/%2e%2e/%2e%2e/src/main/index.ts','/etc/passwd','/%2e%2e%5csettings.json','/C:/Windows/win.ini','/assets/test.map','/%ZZ','/%00']){const response=await request(port,url,{token});assert.ok([400,404].includes(response.status),url);assert.doesNotMatch(response.text,/import .*electron|root:x:/)}
   assert.equal((await request(port,'/',{token,method:'HEAD'})).text,'')
  })
  await check('A-08 round-trip empty/missing key preserves real disk and unavailable flag',async()=>{
   const visible=(await invoke(IPC.settingsGet)).json();const unavailable=settingsStore.get().modelProfiles[0].apiKeyUnavailable
   noSecrets(await invoke(IPC.settingsSave,[visible]));assert.equal(desktopKey(),'fixture-key-alpha');assert.equal(settingsStore.get().modelProfiles[0].apiKeyUnavailable,unavailable)
   const profile=(await invoke(IPC.modelProfileList)).json().profiles.find(p=>p.id==='profile-default');profile.name='renamed';noSecrets(await invoke(IPC.modelProfileSave,[profile]));assert.equal(desktopKey(),'fixture-key-alpha')
   delete profile.apiKey;noSecrets(await invoke(IPC.modelProfileSave,[profile]));assert.equal(desktopKey(),'fixture-key-alpha')
   noSecrets(await invoke(IPC.modelProfileSave,[{...profile,apiKey:'fixture-key-beta'}]));assert.equal(desktopKey(),'fixture-key-beta')
   const restarted=new SettingsStore();assert.equal(restarted.get().modelProfiles[0].apiKey,'fixture-key-beta')
   assert.doesNotMatch(fs.readFileSync(path.join(userData,'settings.json'),'utf8'),/fixture-key-/)
   const clean=mod.protectPhoneInput(IPC.settingsSave,[{modelProfiles:[{...profile,apiKey:'',apiKeyEnc:'forged'}],phone:{enabled:false}}],()=>settingsStore.get())[0];assert.equal('phone'in clean,false);assert.equal('apiKeyEnc'in clean.modelProfiles[0],false);assert.equal(clean.modelProfiles[0].apiKey,'fixture-key-beta')
  })
  await check('handler exceptions never expose provider secret/host path',async()=>{
   const original=registry.get(IPC.appInfo);registry.set(IPC.appInfo,()=>{throw new Error('fixture-key-beta '+userData)})
   try {const response=await invoke(IPC.appInfo);assert.equal(response.status,500);assert.deepEqual(response.json(),{error:'invoke_failed'});assert.ok(!response.text.includes(userData))}finally{registry.set(IPC.appInfo,original)}
  })
  await check('input/origin/body/method rejection',async()=>{
   assert.equal((await request(port,'/api/invoke',{method:'POST',token,body:'{'})).status,400)
   assert.equal((await request(port,'/api/invoke',{method:'POST',token,body:{channel:IPC.appInfo},headers:{Origin:'https://other.example'}})).status,403)
   assert.equal((await request(port,'/api/invoke',{token})).status,405)
   assert.equal((await request(port,'/api/invoke',{method:'POST',token,body:{channel:IPC.appInfo,args:{}}})).status,400)
   const response=await request(port,'/api/invoke',{method:'POST',token,body:{channel:IPC.appInfo},headers:{'Content-Type':'text/plain'}});assert.equal(response.status,415)
  })
  await check('P46 cookie identity, upsert, re-pair, CSRF and session exchange',async()=>{
   const initial=(await request(port,'/api/pair',{method:'POST',body:{code:service.status().pairingCode,name:'cookie phone'}}));
   assert.equal(initial.status,200); const value=initial.json();
   const set=initial.headers['set-cookie'];assert.equal(set.length,2);assert.ok(set.every(v=>v.includes('HttpOnly')&&v.includes('SameSite=Strict')&&v.includes('Max-Age=31536000')));
   const cookie=set.map(v=>v.split(';')[0]).join('; ');
   const byCookie=()=>request(port,'/api/invoke',{method:'POST',headers:{Cookie:cookie},body:{channel:IPC.appInfo}});
   const count=service.status().devices.length;
   for(let i=0;i<5;i++)assert.equal((await byCookie()).status,200);
   assert.equal(service.status().devices.length,count);
   assert.equal((await request(port,'/api/invoke',{method:'POST',headers:{Cookie:cookie,Origin:'https://evil.example'},body:{channel:IPC.appInfo}})).status,403);
   assert.equal((await request(port,'/api/invoke',{method:'POST',headers:{Cookie:cookie,Origin:''},body:{channel:IPC.appInfo}})).status,403);
   assert.equal((await request(port,'/api/invoke',{method:'POST',headers:{Cookie:cookie,'Sec-Fetch-Site':'cross-site'},body:{channel:IPC.appInfo}})).status,403);
   const exchange=await request(port,'/api/session',{method:'POST',token:value.token});assert.equal(exchange.status,200);assert.match(exchange.headers['set-cookie'][0],/HttpOnly/);
   await service.control({action:'revoke',id:value.device.id});assert.equal((await byCookie()).status,401);
   const again=await request(port,'/api/pair',{method:'POST',headers:{Cookie:cookie},body:{code:service.status().pairingCode,name:'cookie phone'}});
   assert.equal(again.status,200);assert.equal(again.json().device.id,value.device.id);assert.notEqual(again.json().token,value.token);
   assert.equal(service.status().devices.length,count);assert.equal((await byCookie()).status,401);
   const newer=again.headers['set-cookie'].map(v=>v.split(';')[0]).join('; ');
   assert.equal((await request(port,'/api/invoke',{method:'POST',headers:{Cookie:newer},body:{channel:IPC.appInfo}})).status,200);
   assert.equal(JSON.stringify(service.status()).includes('deviceKey'),false);
   const stream=await fetch('http://127.0.0.1:'+port+'/api/events',{headers:{Cookie:newer}});
   assert.equal(stream.status,200);assert.match(stream.headers.get('content-type'),/text\/event-stream/);await stream.body.cancel();
   const reopened=new PhoneTokenStore(path.join(userData,'phone/devices.json'));
   const stable=reopened.pair(reopened.pairing().pairingCode,'after restart',newer.split('nc_phone_device=')[1]);
   assert.equal(stable.device.id,value.device.id);assert.equal(reopened.list().length,count);
  })
  await check('device revoke and global rotation immediate',async()=>{
   await service.control({action:'revoke',id:device.id});assert.equal((await invoke(IPC.chatList)).status,401)
   const paired=await request(port,'/api/pair',{method:'POST',body:{code:service.status().pairingCode}});token=paired.json().token
   assert.equal((await invoke(IPC.appInfo)).status,200);await service.control({action:'rotate-token'});assert.equal((await invoke(IPC.appInfo)).status,401);assert.equal(service.status().devices.length,0)
  })
  await check('A-07 serialized enable/disable cycles release sockets',async()=>{
   for(let i=0;i<3;i++){const previous=port;await service.control({action:'disable'});assert.equal(service.status().port,0);const claim=http.createServer();await listen(claim,previous);await close(claim);port=(await service.control({action:'enable',port:basePort})).port}
   await Promise.all([service.control({action:'disable'}),service.control({action:'enable',port:basePort}),service.control({action:'disable'})]);assert.equal(service.status().enabled,false)
  })
  await check('pair expiry/five failures/restart/lastSeen',async()=>{
   let now=1_000;const file=path.join(temp,'token-unit/devices.json'),store=new PhoneTokenStore(file,()=>now)
   const first=store.pairing().pairingCode;for(let i=0;i<5;i++)assert.equal(store.pair(first==='000000'?'000001':'000000'),null);assert.notEqual(store.pairing().pairingCode,first)
   const next=store.pairing().pairingCode;now+=300_000;assert.equal(store.pair(next),null)
   const valid=store.pair(store.pairing().pairingCode);now+=61_000;assert.equal(store.authenticate(valid.token).lastSeenAt,now)
   const reload=new PhoneTokenStore(file,()=>now);assert.equal(reload.authenticate(valid.token).id,valid.device.id);reload.revoke(valid.device.id);assert.equal(reload.authenticate(valid.token),null)
  })
  await check('static symlink escape fails before listening',async()=>{
   const dir=path.join(temp,'symlink-root'),outside=path.join(temp,'outside');fs.mkdirSync(dir);fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'secret.json'),'{}');fs.symlinkSync(outside,path.join(dir,'escape'),'junction')
   const server=new PhoneServer({rendererRoot:dir,tokens:new PhoneTokenStore(path.join(temp,'unused/devices.json')),settings:()=>settingsStore.get()});await assert.rejects(server.start(basePort),/symlink/);assert.equal(server.port,0)
  })
  // Actual generated preload remains additive and forwards desktop-only control via IPC.
  await check('desktop preload phone interface forwards without Node renderer code',async()=>{
   const ts=require('typescript'),exposed={},invocations=[]
   const compiled=ts.transpileModule(fs.readFileSync(path.join(root,'src/preload/index.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
   const bridge=Object.fromEntries([...fs.readFileSync(path.join(root,'src/shared/bridge.ts'),'utf8').matchAll(/^  (\w+): '(bridge:[^']+)'/gm)].map(match=>[match[1],match[2]]))
   vm.runInNewContext(compiled,{exports:{},process:{argv:[]},require:name=>name==='electron'?{contextBridge:{exposeInMainWorld:(key,value)=>exposed[key]=value},ipcRenderer:{invoke:(...args)=>{invocations.push(args);return Promise.resolve(null)},on(){},off(){}}}:name==='@shared/ipc'?{IPC}:name==='@shared/bridge'?{BRIDGE_IPC:bridge}:(()=>{throw new Error(name)})()})
   await exposed.nahida.phone.status();await exposed.nahida.phone.control({action:'enable'});assert.equal(invocations[0][0],IPC.phoneStatus);assert.equal(invocations[1][0],IPC.phoneControl)
  })
  await check('pair endpoint rate limiting bounds guessing',async()=>{
   const active=await service.control({action:'enable',port:basePort});port=active.port
   const responses=[];for(let i=0;i<31;i++)responses.push((await request(port,'/api/pair',{method:'POST',body:{code:'invalid'}})).status)
   assert.equal(responses.at(-1),429);await service.control({action:'disable'})
  })
  await check('enabled preference survives service restart and devices remain valid',async()=>{
   const active=await service.control({action:'enable',port:basePort});port=active.port
   const paired=(await request(port,'/api/pair',{method:'POST',body:{code:active.pairingCode}})).json()
   await service.stop();assert.equal(settingsStore.get().phone.enabled,true)
   const restarted=new PhoneService({userData:()=>userData,rendererRoot:()=>path.join(root,'out/renderer'),settings:new SettingsStore()})
   try{const status=await restarted.start();assert.equal(status.enabled,true);assert.equal((await request(status.port,'/api/invoke',{method:'POST',token:paired.token,body:{channel:IPC.appInfo}})).status,200)}finally{await restarted.control({action:'disable'})}
  })
  await check('ten occupied ports fail closed and release partial state',async()=>{
   const holders=[];let first=0
   try{
    for(let attempt=0;attempt<10;attempt++){
     try{const initial=http.createServer();await listen(initial,0);holders.push(initial);first=initial.address().port;if(first>65526)throw new Error('high port');for(let i=1;i<10;i++){const item=http.createServer();await listen(item,first+i);holders.push(item)};break}
     catch{for(const item of holders.splice(0))await close(item);first=0}
    }
    assert.ok(first&&holders.length===10,'contiguous port fixture')
    const server=new PhoneServer({rendererRoot:path.join(root,'out/renderer'),tokens:new PhoneTokenStore(path.join(temp,'occupied/devices.json')),settings:()=>settingsStore.get()})
    await assert.rejects(server.start(first),/ports exhausted/);assert.equal(server.port,0);await server.stop()
   }finally{for(const item of holders)await close(item)}
  })
  await check('empty round-trip preserves unavailable ciphertext after real reload',async()=>{
   const file=path.join(userData,'settings.json'),raw=JSON.parse(fs.readFileSync(file,'utf8'));raw.modelProfiles[0].apiKeyEnc=Buffer.from('unreadable ciphertext').toString('base64');raw.apiKeyEnc=raw.modelProfiles[0].apiKeyEnc;fs.writeFileSync(file,JSON.stringify(raw))
   const failed=new SettingsStore(),before=failed.get();assert.equal(before.modelProfiles[0].apiKeyUnavailable,true)
   const visible=mod.sanitizeResponse(IPC.settingsGet,before);const patch=mod.protectPhoneInput(IPC.settingsSave,[visible],()=>failed.get())[0];failed.save(patch)
   const after=new SettingsStore().get();assert.equal(after.modelProfiles[0].apiKeyUnavailable,true);assert.equal(after.modelProfiles[0].apiKey,'');assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).modelProfiles[0].apiKeyEnc,raw.modelProfiles[0].apiKeyEnc)
  })
  const report={schemaVersion:1,status:'PASS',recorded:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),scope:'isolated real main handlers + real settings encryption fixture + real TCP HTTP; Electron API binding separately probed; no live user data or true phone UI',registrySize:registry.size,registeredSize:registered.size,results,pathPolicy:{removed:['app:info.userDataPath','app:info.promptRoot'],otherPaths:'pass through to authenticated paired controllers to preserve full host editing'},portFallback:{requested:basePort,actual:port},sourceHashes:Object.fromEntries([...new Set([...Object.keys(exports),...fs.readdirSync(path.join(root,'src/main/features/phone')).filter(file=>file.endsWith('.ts')).map(file=>'src/main/features/phone/'+file),'src/shared/phone.ts','src/shared/api.ts','src/shared/types.ts','src/preload/index.ts','src/main/index.ts','scripts/phone/probe-phone-server.mjs','scripts/phone/gen-whitelist.mjs'])].map(file=>[file,createHash('sha256').update(fs.readFileSync(path.join(root,file))).digest('hex')]))}
  fs.writeFileSync(path.join(evidence,'p46-auth-regression.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({status:report.status,checks:results.length,registrySize:registry.size}))
 } finally {await service.stop();await close(blocker)}
}