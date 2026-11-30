#!/usr/bin/env node
/**
 * P4.3: real production main/preload + paired HTTP/shim, synthetic isolated userData.
 * Usage: node scripts/phone/probe-sidebar-split.mjs --run
 * Requires already-built out/{main,preload,renderer} and baseline/p43-build-before/renderer.
 * Never builds, bundles, patches product code, mocks business APIs, or uses real userData.
 * A07 captures A/A/B/B in ONE production-preload BrowserWindow and compares exact BGRA
 * pixels outside the unchanged sidebar rectangle. Nonzero controls remain failures.
 * The parent agent owns build provenance, A08/full-suite/UI_MAP reporting and execution.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline')
const require=createRequire(import.meta.url)
const value=(name,fallback)=>process.argv.find(a=>a.startsWith('--'+name+'='))?.slice(name.length+3)??fallback
const errorOf=e=>({name:e?.name??'Error',message:e?.message??String(e),stack:e?.stack??String(e),code:e?.code??null,cause:e?.cause?errorOf(e.cause):null})
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')

if(!process.argv.includes('--run')){
 console.log('Usage: node scripts/phone/probe-sidebar-split.mjs --run [--before=ABS_RENDERER_DIR] [--timeout=600000] [--keep-temp]')
 console.log('No build/run on import. Existing production out/main + out/preload + out/renderer and p43-build-before/renderer are required. Exact raw controls and full errors are retained.')
}else await main()

async function main(){
 const at=new Date().toISOString(),attempt='p43-v5-validation-'+at.replace(/[:.]/g,'-')+'-'+process.pid
 const attemptDir=path.join(base,attempt),temp=fs.mkdtempSync(path.join(os.tmpdir(),'nc-p43-'))
 const receipt=path.join(temp,'receipt.json'),runner=path.join(temp,'probe.cjs')
 const before=path.resolve(value('before',path.join(base,'p43-build-before/renderer')))
 const builds=JSON.parse(fs.readFileSync(path.join(base,'p43-v5-builds.json'),'utf8'));if(!builds.sourceStable)throw Error('Unstable build sources');
 const config={functionalOnly:process.argv.includes('--functional-only'),builds,root,base,attemptDir,temp,receipt,before,after:path.join(root,'out/renderer'),userData:path.join(temp,'userData'),at}
 const result={schemaVersion:1,status:'FAIL',recorded:at,attempt,environment:{isolatedUserData:config.userData},checks:[],errors:[]}
 let child,timer,code=null,signal=null,timedOut=false
 fs.mkdirSync(attemptDir,{recursive:true});console.log(JSON.stringify({attemptDir,temp,receipt}))
 const log=path.join(attemptDir,'electron.log'),fd=fs.openSync(log,'wx')
 try{
  const required=['out/main/index.js','out/preload/index.js','out/renderer/index.html'].map(p=>path.join(root,p)).concat(path.join(before,'index.html'))
  for(const file of required)if(!fs.existsSync(file))throw Error('Missing prebuilt artifact: '+file)
  result.artifacts=Object.fromEntries(required.map(file=>[file,{sha256:sha(fs.readFileSync(file)),mtime:fs.statSync(file).mtime.toISOString()}]))
  fs.writeFileSync(runner,'('+run.toString()+')('+JSON.stringify(config)+').catch(error=>{console.error(error?.stack||error);require("electron").app.exit(1)})\n')
  const env={...process.env};for(const k of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','NAHIDA_RELEASE_SMOKE'])delete env[k]
  child=spawn(require('electron'),[runner],{cwd:root,env,stdio:['ignore',fd,fd]})
  const timeout=Number(value('timeout','600000'));if(!Number.isFinite(timeout)||timeout<30000)throw Error('timeout must be finite and >=30000')
  timer=setTimeout(()=>{timedOut=true;child.kill()},timeout)
  ;({code,signal}=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',(code,signal)=>resolve({code,signal}))}))
  if(fs.existsSync(receipt))Object.assign(result,JSON.parse(fs.readFileSync(receipt,'utf8')))
  else result.errors.push({stage:'launcher',error:errorOf(Error('Electron exited without receipt'))})
 }catch(error){result.errors.push({stage:'launcher',error:errorOf(error)})}
 finally{
  clearTimeout(timer);if(child&&child.exitCode===null)child.kill();fs.closeSync(fd)
  Object.assign(result,{exit:code,signal,timedOut,attempt,attemptDirectory:attemptDir,log:path.relative(base,log).split(path.sep).join('/'),finished:new Date().toISOString()})
  if(code!==0||signal||timedOut||result.errors.length||result.checks.some(c=>c.status==='FAIL'))result.status='FAIL'
  const final=path.join(base,'p43-v5-validation.json')
  if(fs.existsSync(final))fs.copyFileSync(final,path.join(attemptDir,'previous-p43-v5-validation.json'),fs.constants.COPYFILE_EXCL)
  fs.writeFileSync(path.join(attemptDir,'result.json'),JSON.stringify(result,null,2)+'\n')
  fs.writeFileSync(final,JSON.stringify(result,null,2)+'\n')
  if(result.status==='PASS'&&!process.argv.includes('--keep-temp'))fs.rmSync(temp,{recursive:true,force:true,maxRetries:8,retryDelay:150})
  console.log(JSON.stringify({status:result.status,receipt:final,attemptDirectory:attemptDir,tempRetained:result.status!=='PASS'||process.argv.includes('--keep-temp'),checks:result.checks.map(c=>({id:c.id,status:c.status})),errors:result.errors},null,2))
  process.exitCode=result.status==='PASS'?0:1
 }
}

async function run(c){
 const {app,BrowserWindow,nativeImage}=require('electron')
 const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash}=require('node:crypto')
 const sha=b=>createHash('sha256').update(b).digest('hex')
 const errorOf=e=>({name:e?.name??'Error',message:e?.message??String(e),stack:e?.stack??String(e),code:e?.code??null,cause:e?.cause?errorOf(e.cause):null})
 const checks=[],errors=[],pageErrors=[],screenshots=[],desktop=[],events=[],windows=[]
 const settingsFile=path.join(c.userData,'settings.json')
 let win,phone,stage='setup',phoneEnabled=false,fixture,initialRatio
 const progress=()=>fs.writeFileSync(c.receipt,JSON.stringify({schemaVersion:1,status:'FAIL',stage,checks,errors,pageErrors,screenshots,desktop,events},null,2))
 const fail=(where,e)=>{errors.push({stage:where,error:errorOf(e)});progress()}
 const record=async(id,work)=>{stage=id;progress();try{const data=await work();checks.push({id,status:'PASS',...data});progress();return data}catch(e){checks.push({id,status:'FAIL',error:errorOf(e)});fail(id,e);return null}}
 process.on('uncaughtException',e=>{fail('uncaughtException',e);app.exit(1)})
 process.on('unhandledRejection',e=>fail('unhandledRejection',e))
 fs.mkdirSync(c.userData,{recursive:true})
 // No storiesRatio key: exercise migration of an old valid appearance object.
 fs.writeFileSync(settingsFile,JSON.stringify({provider:'mock',defaultCharacterId:'p43-fixture',appearance:{theme:'light'},memory:{enabled:false,autoExtract:false},summary:{enabled:false},bridge:{enabled:false},phone:{enabled:false},permission:{mode:'approve'}}))
 const prompt=path.join(c.userData,'prompt/characters/p43-fixture');fs.mkdirSync(prompt,{recursive:true})
 fs.writeFileSync(path.join(prompt,'soul.md'),'# P43 synthetic fixture\nA deterministic sidebar test character.\n')
 fs.writeFileSync(path.join(prompt,'description.md'),'P43 synthetic fixture\n')
 app.setPath('userData',c.userData);app.setAppPath(c.root);app.disableHardwareAcceleration()
 for(const flag of ['disable-renderer-backgrounding','disable-background-timer-throttling','disable-http-cache'])app.commandLine.appendSwitch(flag)
 app.commandLine.appendSwitch('force-device-scale-factor','1')
 const pause=ms=>new Promise(r=>setTimeout(r,ms))
 const ev=(w,body)=>w.webContents.executeJavaScript('(async()=>{'+body+'})()')
 const wait=async(w,expression,timeout=12000)=>{const until=Date.now()+timeout;while(Date.now()<until){if(await ev(w,'return !!('+expression+')'))return;await pause(40)}throw Error('Timeout: '+expression)}
 const settle=async w=>{await ev(w,'await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await pause(240)}
 const attach=w=>{if(!w.webContents.debugger.isAttached())w.webContents.debugger.attach('1.3')}
 const cdp=async(w,name,args={})=>{let t;try{return await Promise.race([w.webContents.debugger.sendCommand(name,args),new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('CDP timeout: '+name)),15000)})])}finally{clearTimeout(t)}}
 const instrument=(w,label)=>{
  windows.push(w)
  w.webContents.on('console-message',(_event,level,message,line,sourceId)=>{if(level===3)pageErrors.push({label,stage,level,message,line,sourceId})})
  w.webContents.on('render-process-gone',(_event,details)=>fail(label+' render-process-gone',Error(JSON.stringify(details))))
  w.webContents.on('preload-error',(_event,preloadPath,error)=>fail(label+' preload '+preloadPath,error))
  w.webContents.on('did-fail-load',(_event,code,description,url,isMainFrame)=>{if(isMainFrame)fail(label+' did-fail-load',Error(JSON.stringify({code,description,url})))})
  w.webContents.setBackgroundThrottling(false);attach(w)
 }
 const load=async(w,renderer,hash='/chat')=>{await w.loadURL('about:blank');await w.loadFile(path.join(renderer,'index.html'),{hash});await wait(w,'window.nahida && document.querySelector(".app-shell")');await settle(w)}
 const settings=()=>ev(win,'return await window.nahida.settings.get()')
 const saveRatio=async(w,ratio)=>{await ev(w,'const s=await window.nahida.settings.get();return await window.nahida.settings.save({appearance:{...s.appearance,storiesRatio:'+JSON.stringify(ratio)+'}})');await pause(200)}
 const reset=async(w=win)=>{await saveRatio(win,0.45);if(w===phone){await w.loadURL(w.webContents.getURL());await wait(w,'document.querySelector(".phone-menu-button")');await settle(w);await ev(w,'if(document.querySelector(".app-shell").dataset.drawer!=="open")document.querySelector(".phone-menu-button").click()');await wait(w,'document.querySelector(".app-shell").dataset.drawer==="open"');await settle(w)}else{await load(w,c.after);await chooseSession(w,fixture.empty.title)}await assertContract(w)}
 const chooseSession=async(w,title)=>{
  await ev(w,'location.hash="/chat"');await wait(w,'document.querySelector(".session-list")')
  await wait(w,'[...document.querySelectorAll(".session-item__main")].some(n=>n.title==='+JSON.stringify(title)+')')
  await ev(w,'const n=[...document.querySelectorAll(".session-item__main")].find(n=>n.title==='+JSON.stringify(title)+');if(!n)throw Error("Missing fixture session");n.click()')
  await wait(w,'document.querySelector(".session-item.is-active .session-item__main")?.title==='+JSON.stringify(title));await settle(w)
 }
 const point=async(w,selector)=>ev(w,'const n=document.querySelector('+JSON.stringify(selector)+');if(!n)throw Error("Missing target");const r=n.getBoundingClientRect(),p={x:r.x+r.width/2,y:r.y+r.height/2};const hit=document.elementFromPoint(p.x,p.y);if(!n.contains(hit))throw Error("Occluded target: '+selector.replaceAll('"','')+'");return p')
 const mouse=async(w,dy)=>{
  const p=await point(w,'.sidebar-divider[role="separator"]')
  await cdp(w,'Input.dispatchMouseEvent',{type:'mouseMoved',...p})
  await cdp(w,'Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...p})
  try{for(let i=1;i<=12;i++){await cdp(w,'Input.dispatchMouseEvent',{type:'mouseMoved',button:'left',buttons:1,x:p.x,y:Math.max(1,Math.min(858,p.y+dy*i/12))});await pause(16)}}
  finally{await cdp(w,'Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,x:p.x,y:Math.max(1,Math.min(858,p.y+dy))})}
  await settle(w)
 }
 const touch=async(w,p,dy=0)=>{
  const trace=[]
  const send=async(type,points)=>{trace.push({type,touchPoints:points});await cdp(w,'Input.dispatchTouchEvent',{type,touchPoints:points})}
  await send('touchStart',[{id:1,...p,radiusX:2,radiusY:2,force:1}])
  try{if(dy)for(let i=1;i<=12;i++){await send('touchMove',[{id:1,x:p.x,y:p.y+dy*i/12,radiusX:2,radiusY:2,force:1}]);await pause(20)}}
  finally{await send('touchEnd',[])}
  await settle(w);return trace
 }
 const openDrawer=async w=>{if(await ev(w,'return document.querySelector(".app-shell")?.dataset.drawer!=="open"'))await touch(w,await point(w,'.phone-menu-button'));await wait(w,'document.querySelector(".app-shell").dataset.drawer==="open"');await settle(w)}
 const geometry=async w=>ev(w,'const rect=n=>n.getBoundingClientRect().toJSON(),s=document.querySelector("#chat-sidebar"),split=s.querySelector(".sidebar__split"),recent=s.querySelector("#sidebar-recent-pane"),stories=s.querySelector("#sidebar-stories-pane"),divider=s.querySelector(".sidebar-divider"),r=recent.querySelector(".session-list"),t=stories.querySelector(".story-list");return {viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},sidebar:rect(s),split:rect(split),recent:rect(recent),stories:rect(stories),divider:rect(divider),aria:{role:divider.getAttribute("role"),orientation:divider.getAttribute("aria-orientation"),now:divider.getAttribute("aria-valuenow"),min:divider.getAttribute("aria-valuemin"),max:divider.getAttribute("aria-valuemax"),controls:divider.getAttribute("aria-controls"),tabIndex:divider.tabIndex},computed:{sidebarOverflow:getComputedStyle(s).overflowY,splitOverflow:getComputedStyle(split).overflowY,recentOverflow:getComputedStyle(r).overflowY,storiesOverflow:getComputedStyle(t).overflowY,recentMin:getComputedStyle(recent).minHeight,storiesMin:getComputedStyle(stories).minHeight,touchAction:getComputedStyle(divider).touchAction},lists:{recent:{rect:rect(r),scrollTop:r.scrollTop,scrollHeight:r.scrollHeight,clientHeight:r.clientHeight},stories:{rect:rect(t),scrollTop:t.scrollTop,scrollHeight:t.scrollHeight,clientHeight:t.clientHeight}},outerScroll:{windowX:scrollX,windowY:scrollY,document:document.documentElement.scrollTop,body:document.body.scrollTop,sidebar:s.scrollTop,split:split.scrollTop},recentRows:[...r.querySelectorAll(".session-item")].map(rect),storyRows:[...t.querySelectorAll(".story-card")].map(rect),drawer:document.querySelector(".app-shell").dataset.drawer}')
 const assertContract=async w=>{
  await wait(w,'document.querySelector("#chat-sidebar .sidebar__split #sidebar-recent-pane .session-list") && document.querySelector("#chat-sidebar .sidebar__split > .sidebar-divider[role=separator]") && document.querySelector("#chat-sidebar .sidebar__split #sidebar-stories-pane .story-list")')
  const structure=await ev(w,'const split=document.querySelector("#chat-sidebar .sidebar__split");return [...split.children].map(n=>n.id||n.className)')
  assert.equal(structure[0],'sidebar-recent-pane');assert.match(structure[1],/sidebar-divider/);assert.equal(structure[2],'sidebar-stories-pane')
  const heads=await ev(w,'return ["sidebar-recent-pane","sidebar-stories-pane"].map(id=>{const p=document.getElementById(id),list=p.querySelector(".session-list,.story-list"),h=p.querySelector(".sidebar__section-title");return {id,exists:!!h,outsideList:!!h&&!list.contains(h),text:h?.textContent.trim(),rect:h?.getBoundingClientRect().toJSON()}})')
  assert.ok(heads.every(h=>h.exists&&h.outsideList));assert.match(heads[0].text,/最近/);assert.match(heads[1].text,/故事/)
  const g=await geometry(w);assert.equal(g.recentRows.length,12);assert.equal(g.storyRows.length,4)
  assert.ok(['auto','scroll'].includes(g.computed.recentOverflow));assert.ok(['auto','scroll'].includes(g.computed.storiesOverflow))
  assert.ok(!['auto','scroll'].includes(g.computed.sidebarOverflow));assert.ok(g.recent.height>=224);assert.ok(g.stories.height>=132)
  assert.ok(parseFloat(g.computed.recentMin)>=224);assert.ok(parseFloat(g.computed.storiesMin)>=132)
  return {structure,heads,g}
 }
 const independent=async w=>{
  await ev(w,'document.querySelector(".session-list").scrollTop=0;document.querySelector(".story-list").scrollTop=0');await settle(w)
  const before=await geometry(w)
  assert.ok(before.lists.recent.scrollHeight>before.lists.recent.clientHeight,'Recent fixture must overflow')
  assert.ok(before.lists.stories.scrollHeight>before.lists.stories.clientHeight,'Story fixture must overflow')
  const heads=()=>ev(w,'return [...document.querySelectorAll("#sidebar-recent-pane > .sidebar__section-title,#sidebar-stories-pane > .sidebar__section-title")].map(n=>n.getBoundingClientRect().toJSON())')
  const h0=await heads()
  await ev(w,'document.querySelector(".story-list").scrollTop=1e6');await settle(w);const story=await geometry(w)
  assert.ok(story.lists.stories.scrollTop>0);assert.equal(story.lists.stories.scrollTop,story.lists.stories.scrollHeight-story.lists.stories.clientHeight)
  assert.equal(story.lists.recent.scrollTop,before.lists.recent.scrollTop);assert.deepEqual(story.outerScroll,before.outerScroll)
  await ev(w,'document.querySelector(".session-list").scrollTop=1e6');await settle(w);const recent=await geometry(w)
  assert.ok(recent.lists.recent.scrollTop>0);assert.equal(recent.lists.recent.scrollTop,recent.lists.recent.scrollHeight-recent.lists.recent.clientHeight)
  assert.equal(recent.lists.stories.scrollTop,story.lists.stories.scrollTop);assert.deepEqual(recent.outerScroll,before.outerScroll)
  assert.deepEqual(await heads(),h0,'Pane titles moved with list scrolling')
  await ev(w,'document.querySelector(".session-list").scrollTop=0;document.querySelector(".story-list").scrollTop=0');await settle(w)
  return {before,story,recent,headingsFixed:true}
 }
 const fourRows=async w=>{
  const g=await geometry(w),r=g.lists.recent.rect
  const complete=g.recentRows.filter(n=>n.top>=Math.max(r.top,0)&&n.bottom<=Math.min(r.bottom,g.viewport.height)&&n.left>=Math.max(r.left,0)&&n.right<=Math.min(r.right,g.viewport.width))
  assert.ok(complete.length>=4,JSON.stringify({complete:complete.length,g}));return {completeRows:complete.length,geometry:g}
 }
 const bounds=g=>{assert.ok(g.recent.height>=224);assert.ok(g.stories.height>=132);assert.ok(g.recent.top>=g.split.top);assert.ok(g.stories.bottom<=g.split.bottom+0.01)}
 const ratioOnDisk=async expected=>{const until=Date.now()+8000;let raw;while(Date.now()<until){raw=fs.readFileSync(settingsFile,'utf8');const v=JSON.parse(raw).appearance?.storiesRatio;if(Number.isFinite(v)&&(expected===undefined||Math.abs(v-expected)<1e-8))return {ratio:v,sha256:sha(raw),raw};await pause(50)}throw Error('settings.json ratio did not persist: '+raw)}
 const recreate=async()=>{
  const old=win,oldId=old.id,prefs=old.webContents.getLastWebPreferences()
  win=new BrowserWindow({show:false,width:1280,height:860,useContentSize:true,webPreferences:{preload:path.join(c.root,'out/preload/index.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,spellcheck:false,backgroundThrottling:false,additionalArguments:['--nahida-theme=light']}})
  instrument(win,'recreated-desktop');old.destroy();assert.ok(old.isDestroyed());assert.notEqual(win.id,oldId)
  await load(win,c.after);await chooseSession(win,fixture.empty.title)
  assert.equal(prefs.contextIsolation,win.webContents.getLastWebPreferences().contextIsolation)
  return {destroyedWindowId:oldId,newWindowId:win.id,oldDestroyed:old.isDestroyed(),sameProductionPreload:true}
 }
 const png=async(w,name)=>{
  const shot=await cdp(w,'Page.captureScreenshot',{format:'png',captureBeyondViewport:false,fromSurface:true}),bytes=Buffer.from(shot.data,'base64'),file=name+'.png',size=nativeImage.createFromBuffer(bytes).getSize()
  fs.writeFileSync(path.join(c.attemptDir,file),bytes);return {file,sha256:sha(bytes),size}
 }
 const locatorShots=async(w,name)=>{
  assert.deepEqual(await ev(w,'return [innerWidth,innerHeight]'),[390,844])
  await ev(w,'document.activeElement?.blur()');await cdp(w,'Input.dispatchMouseEvent',{type:'mouseMoved',x:389,y:843})
  if(await ev(w,'return !!document.querySelector(".ui-grid:not(.ui-grid--hidden)")'))await ev(w,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))')
  await settle(w);const clean=await png(w,name+'-clean');assert.deepEqual(clean.size,{width:390,height:844})
  await ev(w,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))');await settle(w)
  assert.equal(await ev(w,'return !!document.querySelector(".ui-grid:not(.ui-grid--hidden)")'),true)
  const locators=await ev(w,'return [...document.querySelectorAll("[data-ui-target],[data-ui-region]")].map(n=>({label:n.dataset.uiTarget||n.dataset.uiRegion,rect:n.getBoundingClientRect().toJSON()})).filter(n=>n.rect.width&&n.rect.height&&n.rect.right>0&&n.rect.left<innerWidth&&n.rect.bottom>0&&n.rect.top<innerHeight)')
  const grid=await png(w,name+'-grid');assert.deepEqual(grid.size,{width:390,height:844});assert.notEqual(grid.sha256,clean.sha256)
  screenshots.push({name,clean,grid,locators,viewport:await ev(w,'return {width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth}'),geometry:await geometry(w)})
  await ev(w,'window.dispatchEvent(new KeyboardEvent("keydown",{key:"G",code:"KeyG",ctrlKey:true,shiftKey:true,bubbles:true}))');await settle(w)
 }
 // Exclude only the actual sidebar; geometry mismatch is separately a strict failure.
 const compare=(a,b)=>{
  const as=a.image.getSize(),bs=b.image.getSize();assert.deepEqual(as,bs)
  const x=a.image.toBitmap(),y=b.image.toBitmap();assert.equal(x.length,as.width*as.height*4);assert.equal(x.length,y.length)
  assert.deepEqual(a.state.identity,b.state.identity,"Screenshot content identity changed");
  const boundary=a.state.geometry[".app-main"][0].left;assert.equal(boundary,b.state.geometry[".app-main"][0].left);
  const diff=Buffer.alloc(x.length);
  const r=a.state.sidebar,maskGeometryEqual=JSON.stringify(r)===JSON.stringify(b.state.sidebar)
  let outsideSidebar=0,insideSidebar=0,maxChannelDelta=0,redlineChanged=0;let box=null,redlineBox=null
  for(let py=0;py<as.height;py++)for(let px=0;px<as.width;px++){
   const i=(py*as.width+px)*4;let changed=false
   for(let k=0;k<4;k++){const d=Math.abs(x[i+k]-y[i+k]);if(d){changed=true;maxChannelDelta=Math.max(maxChannelDelta,d)}}
   diff[i+3]=255;if(!changed)continue;diff[i]=255;diff[i+2]=255
   if(px>=boundary){redlineChanged++;redlineBox=redlineBox?{left:Math.min(redlineBox.left,px),top:Math.min(redlineBox.top,py),right:Math.max(redlineBox.right,px),bottom:Math.max(redlineBox.bottom,py)}:{left:px,top:py,right:px,bottom:py}}
    const inside=px<boundary
   if(inside)insideSidebar++;else{outsideSidebar++;box=box?{left:Math.min(box.left,px),top:Math.min(box.top,py),right:Math.max(box.right,px),bottom:Math.max(box.bottom,py)}:{left:px,top:py,right:px,bottom:py}}
  }
  const diffFile=a.file.replace(".png", "-vs-"+b.file);fs.writeFileSync(path.join(c.attemptDir,diffFile),nativeImage.createFromBitmap(diff,{width:as.width,height:as.height}).toPNG());
  return {diffFile,redlineChanged,redlineBox,approvedMaskRight:boundary,sidebarRight:r.right,outsideSidebar,insideSidebar,total:outsideSidebar+insideSidebar,maxChannelDelta,outsideBounds:box,maskGeometryEqual,width:as.width,height:as.height,rule:'v4 J25: measured app-main.left is shared mask and redline; exact BGRA, no tolerance'}
 }
 const desktopState=async()=>ev(win,'const n=document.querySelector(".sidebar"),sel=[".app-main",".chat-page",".chat-header",".message-list",".composer",".mode-dock",".settings-page",".settings-page__inner"];return {viewport:[innerWidth,innerHeight,devicePixelRatio],theme:document.documentElement.dataset.theme||"light",sidebar:n?n.getBoundingClientRect().toJSON():null,geometry:Object.fromEntries(sel.map(s=>[s,[...document.querySelectorAll(s)].map(n=>n.getBoundingClientRect().toJSON())])),messages:document.querySelectorAll("[data-message-id]").length,active:document.querySelector(".session-item.is-active .session-item__main")?.title,story:document.querySelector(".story-card.is-active .story-card__title")?.textContent,heading:document.querySelector(".settings-page h1")?.textContent,webContentsId:0}')
 const capture=async(theme,view,variant)=>{
  const renderer=variant.startsWith('before')?c.before:c.after
  await ev(win,'const s=await window.nahida.settings.get();return await window.nahida.settings.save({appearance:{...s.appearance,theme:'+JSON.stringify(theme)+',storiesRatio:0.45}})')
  await load(win,renderer,view.route??'/chat')
  if(view.session)await chooseSession(win,view.session.title)
  if(view.story){await ev(win,'const n=[...document.querySelectorAll(".story-card")].find(n=>n.querySelector(".story-card__title")?.textContent==='+JSON.stringify(view.story.meta.title)+');if(!n)throw Error("Missing story fixture");n.click()');await wait(win,'document.querySelector(".story-card.is-active .story-card__title")?.textContent==='+JSON.stringify(view.story.meta.title));await settle(win)}
  if(view.route)await wait(win,'document.querySelector(".settings-page h1")')
  await wait(win,'(document.documentElement.dataset.theme||"light")==='+JSON.stringify(theme))
  await ev(win,'document.activeElement?.blur();for(const n of document.querySelectorAll(".session-list,.story-list,.settings-page,.settings-nav"))n.scrollTop=0')
  await cdp(win,'Input.dispatchMouseEvent',{type:'mouseMoved',x:1279,y:859});await settle(win)
  const state=await desktopState();state.webContentsId=win.webContents.id;
   state.attribution=await ev(win,'return {widths:Object.fromEntries([".app-main",".chat-page",".chat-body",".message-list"].map(s=>[s,document.querySelector(s)?.getBoundingClientRect().width??null])),horizontalOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth,documentWidth:{scrollWidth:document.documentElement.scrollWidth,clientWidth:document.documentElement.clientWidth},messageScroll:[...document.querySelectorAll(".message-list")].map(n=>({scrollTop:n.scrollTop,clientHeight:n.clientHeight,scrollHeight:n.scrollHeight})),relativeTimeLabels:[...document.querySelectorAll("body *")].filter(n=>!n.children.length&&/刚刚|\\d+\\s*(秒|分钟|小时|天)前/.test(n.textContent)).map(n=>({text:n.textContent,className:n.className,rect:n.getBoundingClientRect().toJSON()}))}');
  state.paintContext=await ev(win,'return [...document.querySelectorAll(".message-action svg,.composer-pick__avatar,.composer__mode-btn,.sidebar")].map(n=>({html:n.outerHTML,style:Object.fromEntries([...getComputedStyle(n)].map(k=>[k,getComputedStyle(n).getPropertyValue(k)])),ancestors:(()=>{const a=[];for(let p=n;p;p=p.parentElement){const c=getComputedStyle(p);a.push({tag:p.tagName,class:p.getAttribute("class"),rect:p.getBoundingClientRect().toJSON(),style:Object.fromEntries(["transform","translate","filter","backdrop-filter","opacity","contain","will-change","overflow","position","z-index","clip-path","isolation"].map(k=>[k,c.getPropertyValue(k)]))})}return a})()}))');
  state.forensics=await ev(win,'const points=[[373,620],[409,620],[296,788],[287,737],[246,100]];return points.map(([x,y])=>({x,y,elements:document.elementsFromPoint(x,y).slice(0,5).map(n=>{const c=getComputedStyle(n);return {tag:n.tagName,className:n.getAttribute("class"),html:n.outerHTML.slice(0,2200),rect:n.getBoundingClientRect().toJSON(),style:Object.fromEntries(["color","backgroundColor","opacity","filter","transform","boxShadow","fontFamily","fontSize","fontWeight","lineHeight","stroke","fill"].map(k=>[k,c[k]]))}})}))');
  state.identity=await ev(win,'const ids=[...document.querySelectorAll("[data-message-id]")].map(n=>n.dataset.messageId);const activeTitle=document.querySelector(".story-card.is-active .story-card__title")?.textContent??null;const stories=await window.nahida.story.list();const story=stories.find(s=>s.title===activeTitle);const sessions=await window.nahida.chat.listSessions();let session=story?await window.nahida.story.session(story.storyId):sessions.find(s=>s.title===document.querySelector(".session-item.is-active .session-item__main")?.title);if(!session)throw Error("Active session unresolved");const expected=session.messages.map(m=>m.id);if(JSON.stringify(ids)!==JSON.stringify(expected))throw Error("DOM messages differ from active session");return {sessionId:session.id,storyId:story?.storyId??null,messageCount:ids.length,firstMessageId:ids[0]??null,lastMessageId:ids.at(-1)??null,messageIds:ids}');
  assert.deepEqual(state.viewport,[1280,860,1]);assert.equal(state.theme,theme)
  if(view.messageCount!==undefined)assert.equal(state.messages,view.messageCount)
  const hashes=[];let image,previous='',consecutive=0
  for(let i=0;i<20;i++){image=await win.webContents.capturePage();const hash=sha(image.toBitmap());hashes.push(hash);consecutive=hash===previous?consecutive+1:1;previous=hash;if(consecutive>=3)break;await pause(160)}
  const bytes=image.toPNG(),file='desktop-'+theme+'-'+view.id+'-'+variant+'.png'
  fs.writeFileSync(path.join(c.attemptDir,file),bytes)
  const data={file,sha256:sha(bytes),bitmapSha256:sha(image.toBitmap()),stable:consecutive>=3,consecutive,hashes,state,size:image.getSize(),renderer}
  screenshots.push(data);progress();return {...data,image}
 }
 const watchdog=setTimeout(()=>{fail(stage,Error('Electron probe deadline'));app.exit(1)},570000)
 try{
  await app.whenReady();require(path.join(c.root,'out/main/index.js'))
  const until=Date.now()+15000;while(Date.now()<until&&!BrowserWindow.getAllWindows().length)await pause(30)
  win=BrowserWindow.getAllWindows()[0];assert.ok(win,'Production main did not create window')
  win.setContentSize(1280,860);instrument(win,'production-desktop');await wait(win,'window.nahida?.settings && document.querySelector(".app-shell")')
  const productionPrefs=win.webContents.getLastWebPreferences()
  events.push({id:'production-preferences',preferences:productionPrefs});progress()
  // This Electron runtime filters preload out of getLastWebPreferences. Bind the actual
  // production main artifact and its source window config instead of guessing an absent field.
  assert.equal(productionPrefs.contextIsolation,true);assert.equal(productionPrefs.nodeIntegration,false);assert.equal(productionPrefs.sandbox,true)
  const windowSource=fs.readFileSync(path.join(c.root,'src/main/window.ts'),'utf8')
  assert.ok(windowSource.includes("preload: join(__dirname, '../preload/index.js')"))
  events.push({id:'preload-provenance',method:'unmodified production main created the window; window.ts config + build hashes + working IPC; runtime preferences omit preload',windowSourceSha256:sha(windowSource),configuredPreload:path.join(c.root,'out/preload/index.js')})
  initialRatio=(await settings()).appearance.storiesRatio
  // All fixture mutations cross the unmodified production preload/IPC APIs.
  fixture=await ev(win,'const sessions=[];for(let i=0;i<12;i++)sessions.push(await window.nahida.chat.createSession({title:"P43 recent "+String(i+1).padStart(2,"0"),mode:i===1?"agent":"chat",characterId:"p43-fixture"}));await window.nahida.chat.queueMessage({sessionId:sessions[0].id,content:"P43 synthetic persisted message for strict desktop comparison."});const stories=[];for(let i=0;i<4;i++)stories.push(await window.nahida.story.create({title:"P43 story "+(i+1),characterId:"p43-fixture",synopsis:"Synthetic sidebar fixture "+(i+1)+" — a quiet garden beyond the window.",openingText:"The synthetic story starts in a quiet garden."}));return {sessions,stories,empty:sessions[11],messages:sessions[0],agent:sessions[1]}')
  await load(win,c.after);await chooseSession(win,fixture.empty.title)
   if(!c.functionalOnly)await record('ruler-self-test',async()=>{
    const wa=new BrowserWindow({show:false,width:1280,height:860,useContentSize:true,webPreferences:{preload:path.join(c.root,'out/preload/index.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    const wb=new BrowserWindow({show:false,width:1280,height:860,useContentSize:true,webPreferences:{preload:path.join(c.root,'out/preload/index.js'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
    instrument(wa,'build-A');instrument(wb,'build-B');c.before=c.builds.builds.A.renderer;c.after=c.builds.builds.B.renderer;await load(wa,c.before);await load(wb,c.after);
    for(const view of [{id:'chat-messages',session:fixture.messages,messageCount:1},{id:'story',story:fixture.stories[0],messageCount:1}]){
     win=wa;const a0=await capture('light',view,'before-control'),a1=await capture('light',view,'before');win=wb;const b0=await capture('light',view,'after'),b1=await capture('light',view,'after-control');
     const row={view:view.id,captures:[a0,a1,b0,b1].map(({image,...rest})=>rest),negativeBefore:compare(a0,a1),beforeAfter:compare(a1,b0),negativeAfter:compare(b0,b1)};desktop.push(row);assert.notEqual(a1.state.webContentsId,b0.state.webContentsId);progress();
    }
    return {mainPid:process.pid,windowA:wa.id,windowB:wb.id,builds:c.builds.dir,result:desktop.some(r=>r.beforeAfter.total)?'PIXEL_RULER_NONDISCRIMINATING':'IDENTICAL_CHECK_ASSETS',rows:desktop.map(r=>({view:r.view,AA:r.negativeBefore.total,AB:r.beforeAfter.total,BB:r.negativeAfter.total,bodyAB:r.beforeAfter.outsideSidebar}))};
   });
   c.after=path.join(c.root,'out/renderer');
  await record('contract',async()=>{assert.equal(initialRatio,0.45);return {initialMissingFieldDefault:initialRatio,...await assertContract(win),fixture:{ordinarySessions:fixture.sessions.length,storyCount:fixture.stories.length,character:'p43-fixture'}}})
  await record('A-01',()=>independent(win))
  await record('A-02',async()=>{assert.equal((await settings()).appearance.storiesRatio,0.45);return await fourRows(win)})
  await record('A-03',async()=>{
   await reset();const before=await geometry(win);await mouse(win,80);const after=await geometry(win),recentDelta=after.recent.height-before.recent.height,storyDelta=after.stories.height-before.stories.height
   events.push({id:'A-03',requestedMouseDeltaY:80,before,after,recentDelta,storyDelta});progress()
   assert.ok(recentDelta>=40,JSON.stringify({recentDelta,storyDelta}));assert.ok(storyDelta<=-40,JSON.stringify({recentDelta,storyDelta}))
   return {requestedMouseDeltaY:80,before,after,recentDelta,storyDelta}
  })
  await record('A-04',async()=>{
   await reset();const before=await geometry(win);await mouse(win,70);const changed=await geometry(win),disk=await ratioOnDisk(),apiBefore=(await settings()).appearance.storiesRatio
   assert.ok(Math.abs(apiBefore-0.45)>0.01,'Persistence test requires a changed ratio');assert.equal(disk.ratio,apiBefore)
   fs.writeFileSync(path.join(c.attemptDir,'A04-settings.json'),disk.raw)
   const recreation=await recreate(),apiAfter=(await settings()).appearance.storiesRatio,after=await geometry(win)
   assert.equal(apiAfter,disk.ratio);assert.equal(after.recent.height,changed.recent.height);assert.equal(after.stories.height,changed.stories.height)
   return {before,changed,after,recreation,settingsFile:'A04-settings.json',disk:{ratio:disk.ratio,sha256:disk.sha256},apiBefore,apiAfter,method:'actual BrowserWindow.destroy then fresh BrowserWindow using production preload; not reload'}
  })
  await record('A-05',async()=>{
   await reset();const samples=[]
   for(const delta of [-4000,4000]){await mouse(win,delta);const g=await geometry(win),disk=await ratioOnDisk();samples.push({requestedDelta:delta,geometry:g,ratio:disk.ratio});events.push({id:'A-05',...samples.at(-1)});progress();bounds(g);assert.ok(disk.ratio>=0.25&&disk.ratio<=0.75)}
   assert.ok(samples[0].ratio>samples[1].ratio,'Up/down extremes must not be identical')
   return {samples}
  })
  await record('a11y-keyboard',async()=>{
   await reset();const before=await geometry(win),a=before.aria
   assert.equal(a.orientation,'horizontal');assert.ok(Number.isFinite(Number(a.now))&&a.now!==null);assert.ok(a.tabIndex>=0)
   await ev(win,'document.querySelector(".sidebar-divider").focus()')
   await cdp(win,'Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});await cdp(win,'Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown',windowsVirtualKeyCode:40});await settle(win);const down=await geometry(win)
   assert.ok(down.recent.height>before.recent.height&&down.stories.height<before.stories.height)
   await cdp(win,'Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowUp',code:'ArrowUp',windowsVirtualKeyCode:38});await cdp(win,'Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowUp',code:'ArrowUp',windowsVirtualKeyCode:38});await settle(win);const up=await geometry(win)
   assert.ok(up.recent.height<down.recent.height&&up.stories.height>down.stories.height);return {before,down,up}
  })
  await record('normalization-save',async()=>{
   // Missing on partial save preserves the existing value; missing on initial load is checked above.
   await saveRatio(win,0.61)
   const cases=[{label:'missing',expression:'undefined',expected:0.61},{label:'null',expression:'null',expected:0.45},{label:'string',expression:'"0.6"',expected:0.45},{label:'NaN',expression:'NaN',expected:0.45},{label:'Infinity',expression:'Infinity',expected:0.45},{label:'below',expression:'-10',expected:0.25},{label:'above',expression:'10',expected:0.75}]
   const rows=[]
   for(const item of cases){const actual=await ev(win,'const s=await window.nahida.settings.get(),appearance={...s.appearance};'+(item.label==='missing'?'delete appearance.storiesRatio;':'appearance.storiesRatio='+item.expression+';')+'return (await window.nahida.settings.save({appearance})).appearance.storiesRatio');const disk=await ratioOnDisk(actual);rows.push({label:item.label,expected:item.expected,actual,diskRatio:disk.ratio});events.push({id:'normalization-save',...rows.at(-1)});assert.equal(actual,item.expected)}
   await reset();return {rows,transport:'real production preload IPC serialization'}
  })
   await record('A-06-touch',async()=>{
    await load(win,c.after);await chooseSession(win,fixture.empty.title);await saveRatio(win,0.45);
    const enabled=await ev(win,'return await window.nahida.phone.control({action:"enable"})');phoneEnabled=true;
    const origin='http://127.0.0.1:'+enabled.port+'/';const response=await fetch(origin+'api/pair',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin.slice(0,-1),'Sec-Fetch-Site':'same-origin'},body:JSON.stringify({code:enabled.pairingCode,name:'P43 v5 real-window'})});assert.equal(response.status,200);const paired=await response.json();
    phone=new BrowserWindow({show:false,width:390,height:844,useContentSize:true,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});instrument(phone,'real-390-window');
    await phone.loadURL(origin+'#t='+paired.token);await wait(phone,'document.querySelector(".phone-menu-button")');await settle(phone);await chooseSession(phone,fixture.empty.title);await openDrawer(phone);const drawerGeometry=await geometry(phone);assert.equal(drawerGeometry.sidebar.width,320);await independent(phone);await fourRows(phone);
    const before=await geometry(phone);assert.deepEqual(before.viewport,{width:390,height:844,dpr:1});const trace=await touch(phone,await point(phone,'.sidebar-divider'),80),after=await geometry(phone);events.push({id:'touch',before,after,trace});progress();
    assert.ok(after.recent.height-before.recent.height>=40);assert.ok(before.stories.height-after.stories.height>=40);assert.deepEqual(after.outerScroll,before.outerScroll);assert.equal(after.drawer,'open');assert.equal(after.computed.touchAction,'none');await locatorShots(phone,'v5-phone-touch');return {before,after,trace};
   });
   await record('J-23-four-rows',async()=>{
    const results=[];
    for(const [label,w] of [['desktop',win],['phone',phone]]){if(!w)throw Error('Phone not created');for(const [mode,ratio] of [['default',0.45],['upper-extreme',0.75],['lower-extreme',0.25]]){
     await saveRatio(w,ratio);assert.equal((await ev(w,'return await window.nahida.settings.get()')).appearance.storiesRatio,ratio);if(w===phone){const nextURL=new URL(w.webContents.getURL());nextURL.searchParams.set("p43Probe",mode+"-"+Date.now());await w.loadURL(nextURL.href);await wait(w,'document.querySelector(".phone-menu-button")');await settle(w);await ev(w,'if(document.querySelector(".app-shell").dataset.drawer!=="open")document.querySelector(".phone-menu-button").click()');await wait(w,'document.querySelector(".app-shell").dataset.drawer==="open"');await settle(w)}else{await load(w,c.after);await chooseSession(w,fixture.empty.title)}
     if(w===phone&&mode!=="default"){
      const before=await geometry(w),trace=await touch(w,await point(w,".sidebar-divider"),mode==="upper-extreme"?-500:500),after=await geometry(w);
      assert.equal(after.aria.now,mode==="upper-extreme"?after.aria.max:after.aria.min);assert.deepEqual(after.outerScroll,before.outerScroll);assert.equal(after.drawer,"open");
      const stored=await ratioOnDisk(),apiRatio=(await ev(w,'return await window.nahida.settings.get()')).appearance.storiesRatio;assert.equal(stored.ratio,apiRatio);
      const replacement=new BrowserWindow({show:false,width:390,height:844,useContentSize:true,webPreferences:{offscreen:true,contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});instrument(replacement,'endpoint-persistence-'+mode);
      await replacement.loadURL(w.webContents.getURL());await wait(replacement,'document.querySelector(".phone-menu-button")');await openDrawer(replacement);const restored=await geometry(replacement);
      assert.equal(restored.aria.now,after.aria.now);assert.equal(restored.recent.height,after.recent.height);assert.equal(restored.stories.height,after.stories.height);
      events.push({id:'phone-endpoint-persistence',mode,before,after,trace,storedRatio:stored.ratio,apiRatio,newWindowId:replacement.id,oldWindowId:w.id,restored});progress();replacement.destroy();
     }
     await ev(w,'document.querySelector(".session-list").scrollTop=0');await settle(w);const g=await geometry(w),box=g.lists.recent.rect,complete=g.recentRows.filter(n=>n.top>=box.top&&n.bottom<=box.bottom);results.push({label,mode,ratio,completeRows:complete.length,geometry:g});events.push({id:'J23-row',...results.at(-1)});progress();
    }}assert.ok(results.every(r=>r.completeRows>=4),JSON.stringify(results.map(({geometry,...rest})=>rest)));return {results};
   });
 }catch(e){
  if(win&&!win.isDestroyed()){
   try{events.push({id:'setup-failure-diagnostic',data:await ev(win,'return {url:location.href,body:document.body.innerText,rows:[...document.querySelectorAll(".session-item__main")].map(n=>({title:n.title,text:n.textContent})),api:(await window.nahida.chat.listSessions()).map(s=>({id:s.id,title:s.title,workspaceId:s.workspaceId})),workspaces:await window.nahida.workspaces.list()}')});const image=await win.webContents.capturePage();fs.writeFileSync(path.join(c.attemptDir,'setup-failure.png'),image.toPNG())}catch(diagnosticError){events.push({id:'diagnostic-error',error:errorOf(diagnosticError)})}
  }
  fail(stage,e)
 }
 finally{
  clearTimeout(watchdog)
  if(phone&&!phone.isDestroyed())phone.destroy()
  if(phoneEnabled&&win&&!win.isDestroyed())try{await ev(win,'return await window.nahida.phone.control({action:"disable"})')}catch(e){fail('disable phone',e)}
  const required=['contract','A-01','A-02','A-03','A-04','A-05','a11y-keyboard','normalization-save','A-06-touch','J-23-four-rows',...(!c.functionalOnly?['ruler-self-test']:[])]
  for(const id of required)if(!checks.some(r=>r.id===id))checks.push({id,status:'FAIL',error:{message:'Not executed after earlier setup failure',stage}})
  const status=errors.length||pageErrors.length||checks.some(r=>r.status!=='PASS')?'FAIL':'PASS'
  const result={schemaVersion:1,status,recorded:c.at,finished:new Date().toISOString(),environment:{electron:process.versions.electron,chromium:process.versions.chrome,isolatedUserData:c.userData,softwareRendering:true,productionMain:'out/main/index.js',productionPreload:'out/preload/index.js',desktop:[1280,860],phone:[390,844],dpr:1},checks,errors,pageErrors,screenshots,desktop,events,scope:{A08:'External: parent runs typecheck/test/build/audit/ui-map',realDevice:'CDP emulation is not physical device evidence'},method:'Synthetic fixture; real production APIs, no service/API replacement; failures and negative controls are never filtered'}
  fs.writeFileSync(c.receipt,JSON.stringify(result,null,2)+'\n')
  for(const w of windows)if(!w.isDestroyed())w.destroy()
  app.exit(status==='PASS'?0:1)
 }
}