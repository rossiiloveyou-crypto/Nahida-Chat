#!/usr/bin/env node
/** Offline-only P4 evidence aggregation. No GUI, test or build processes are launched. */
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {root,base,hash,sourceHashes,probeHashes,hashDifferences,immutableBaseline,parseLog,compareLogs,isJ16Failure,j16} from './verify-phase4.mjs'

export function desktopStrictAdapter(receipt,{evidencePath,sourceNow}={}){
 const issues=[],findings=[],evidenceHashes={},directory=path.dirname(evidencePath),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
 const read=file=>{if(!fs.existsSync(file)){issues.push('Missing '+file);return null}evidenceHashes[file]=hash(file);try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(e){issues.push('Malformed '+file);return null}}
 const themes=['light','dark'],pairs={AA:['anchor-1','anchor-2'],AB:['anchor-1','current-1'],BB:['current-1','current-2'],'AB-repeat':['anchor-2','current-2']}
 const files=['chat-empty','chat-agent','chat-conversation','chat-story-drawer'].flatMap(v=>['ui-clean-v1-'+v+'.png','ui-map-v1-'+v+'.png']).sort()
 const rows=Array.isArray(receipt?.rows)?receipt.rows:[],sets=Array.isArray(receipt?.exactFileSets)?receipt.exactFileSets:[],metadata=Array.isArray(receipt?.captureMetadata)?receipt.captureMetadata:[]
 if(!['PASS','FAIL'].includes(receipt?.status)||rows.length!==64||sets.length!==8||metadata.length!==8)issues.push('Strict schema/count mismatch')
 if(receipt?.status==='FAIL')findings.push({kind:'independent-result',status:'FAIL'})
 const verifiedImages=new Set()
 for(const theme of themes)for(const [kind,pair] of Object.entries(pairs)){
  const group=rows.filter(r=>r.theme===theme&&r.kind===kind),set=sets.filter(r=>r.theme===theme&&r.kind===kind)
  if(group.length!==8||!same(group.map(r=>r.file).sort(),files)||set.length!==1||set[0]?.beforeExact!==true||set[0]?.afterExact!==true)issues.push('Exact matrix coverage '+theme+'/'+kind)
  for(const row of group){
   if(!['PASS','FAIL'].includes(row.status)||!Number.isInteger(row.changedPixels)||row.changedPixels<0||!Number.isInteger(row.maxChannelDelta)||row.maxChannelDelta<0||!same(row.beforeSize,[1280,860])||!same(row.afterSize,[1280,860]))issues.push('Malformed strict row '+theme+'/'+kind+'/'+row.file)
   if(['PASS','FAIL'].includes(row.status)&&(row.status==='FAIL'||row.changedPixels!==0||row.maxChannelDelta!==0))findings.push({theme,kind,file:row.file,status:row.status,changedPixels:row.changedPixels??null,maxChannelDelta:row.maxChannelDelta??null})
   for(const [side,variant] of [['before',pair[0]],['after',pair[1]]]){
    const expected=path.join(directory,'final-window-'+theme,variant,row.file),actual=typeof row[side]==='string'?path.resolve(row[side]):''
    if(actual!==expected||!fs.existsSync(expected)||hash(expected)!==row[side+'Sha256'])issues.push('Strict image SHA/path mismatch '+expected)
    else{verifiedImages.add(expected);evidenceHashes[expected]=row[side+'Sha256']}
   }
  }
 }
 const captureFacts=[]
 for(const theme of themes)for(const variant of ['anchor-1','anchor-2','current-1','current-2']){
  const file=path.join(directory,'final-window-'+theme,variant,'forensic-captures.json'),matches=metadata.filter(m=>typeof m.path==='string'&&path.resolve(m.path)===file),m=matches[0],capture=read(file)
  if(matches.length!==1||m?.allStable!==true||!same(m?.viewports,[[1280,860]])||!same(m?.dprs,[1]))issues.push('Capture metadata mismatch '+file)
  const all=Array.isArray(capture?.captures)?capture.captures:[],own=all.filter(c=>typeof c.variant==='string'&&path.resolve(c.variant)===path.dirname(file))
  if(capture?.softwareRendering!==true||String(capture?.forcedDpr)!=='1'||all.length!==m?.captureCount||own.length!==8)issues.push('Capture count/config mismatch '+file)
  for(const c of all){
   const tail=Array.isArray(c.hashes)?c.hashes.slice(-3):[]
   if(c.stable!==true||c.consecutive<3||tail.length!==3||new Set(tail).size!==1||!same(c.state?.viewport,[1280,860])||c.state?.dpr!==1||c.state?.fonts!=='loaded')issues.push('Unstable capture '+file+'#'+c.index)
  }
  for(const c of own){try{const url=new URL(c.state.url);const observed=fileURLToPath(url);const expected=path.join(directory,variant.startsWith('anchor')?'build-anchor':'build-current-final','renderer/index.html');if(observed!==expected)issues.push('Capture build URL mismatch '+file)}catch{issues.push('Capture URL missing '+file)}}
  captureFacts.push({path:file,count:all.length,ownCount:own.length,sha256:evidenceHashes[file]??null})
 }
 const manifestPath=path.join(directory,'build-manifest-final.json'),manifest=read(manifestPath),current=manifest?.builds?.['current-final'],anchor=manifest?.builds?.anchor
 const rendererSources=Object.fromEntries(Object.entries(sourceNow??{}).filter(([f])=>f.startsWith('src/renderer/'))),sourceChanges=hashDifferences(manifest?.sources,rendererSources)
 if(sourceChanges.length)issues.push('Manifest renderer source binding changed')
 if(manifest?.anchorCommit!=='872c40dfd0542999e2b80fa0104faafaad1d6598'||manifest?.sameMain!==true||manifest?.samePreload!==true)issues.push('Manifest anchor/main/preload mismatch')
 const params=manifest?.softwareCaptureParameters
 if(params?.tolerance!==0||params?.pixelMask!==false||params?.animationsMasked!==false||params?.fontImagesReady!==true||params?.dpr!==1||!same(params?.viewport,[1280,860]))issues.push('Manifest capture parameters mismatch')
 for(const [label,entries] of [['anchor',anchor],['current-final',current]]){
  if(!entries||Object.keys(entries).length<3){issues.push('Missing build manifest '+label);continue}
  for(const [relative,item] of Object.entries(entries)){
   const file=path.resolve(directory,'build-'+label,relative),buildRoot=path.resolve(directory,'build-'+label)+path.sep
   if(!file.startsWith(buildRoot)||!fs.existsSync(file)||hash(file)!==item.sha256||fs.statSync(file).size!==item.bytes)issues.push('Build manifest SHA mismatch '+label+'/'+relative)
  }
 }
 for(const f of ['main/index.js','preload/index.js'])if(!anchor?.[f]?.sha256||anchor[f].sha256!==current?.[f]?.sha256)issues.push('Main/preload differs '+f)
 const outputChanges=[]
 for(const [relative,item] of Object.entries(current??{})){const f=path.join(root,'out',relative);if(!fs.existsSync(f)||hash(f)!==item.sha256)outputChanges.push(relative)}
 if(outputChanges.length)issues.push('Final desktop build differs from current out')
 return {status:issues.length||findings.length?'FAIL':'PASS',evidenceIntegrity:issues.length?'FAIL':'PASS',strictRule:receipt?.strictRule??null,issues,findings,rowCount:rows.length,fileSetCount:sets.length,captureFacts,verifiedImageCount:verifiedImages.size,sourceChanges,outputChanges,evidenceHashes,manifestPath}
}
export function buildFreshness(sourceNow,layout){
 const latest=prefix=>Math.max(0,...Object.keys(sourceNow).filter(f=>f.startsWith(prefix)).map(f=>fs.statSync(path.join(root,f)).mtimeMs))
 const groups=[['main','src/main/',['out/main/index.js']],['preload','src/preload/',['out/preload/index.js']],['renderer','src/renderer/',['out/renderer/index.html',...fs.readdirSync(path.join(root,'out/renderer/assets')).filter(f=>/\.(?:js|css)$/.test(f)).map(f=>'out/renderer/assets/'+f)]]]
 const shared=latest('src/shared/'),checks=groups.map(([name,prefix,outputs])=>{const newestSource=Math.max(latest(prefix),shared);return {name,newestSourceMtimeMs:newestSource,outputs:outputs.map(relative=>{const f=path.join(root,relative),exists=fs.existsSync(f),mtimeMs=exists?fs.statSync(f).mtimeMs:null;return {path:relative,exists,mtimeMs,fresh:exists&&mtimeMs>=newestSource,sha256:exists?hash(f):null}})}})
 const assets=path.join(root,'out/renderer/assets'),text=ext=>fs.readdirSync(assets).filter(f=>f.endsWith(ext)).map(f=>fs.readFileSync(path.join(assets,f),'utf8')).join('\n')
 const css=text('.css'),js=text('.js'),html=fs.readFileSync(path.join(root,'out/renderer/index.html'),'utf8')
 const markers={phoneMenu:js.includes('phone-menu-button'),mobileDrawer:js.includes('phone-drawer-close'),keyboard:js.includes('phoneKeyboard'),responsive720:/max-width:\s*720px/.test(css),viewport:html.includes('viewport'),safeArea:css.includes('safe-area-inset-bottom')}
 const status=checks.every(c=>c.outputs.every(o=>o.fresh))&&Object.values(markers).every(Boolean)?'PASS':'FAIL'
 const recorded=Date.parse(layout?.recorded),latestSource=Math.max(...Object.keys(sourceNow).map(f=>fs.statSync(path.join(root,f)).mtimeMs)),probe=path.join(root,'scripts/phone/probe-phone-layout.mjs')
 const phoneBinding={status:'PARTIAL',method:'Retrospective evidence only: layout captured before command verification; frozen probe uses production phone service with source-bundled backend and out/renderer assets. No capture-time sourceHashes/bundleHashes were emitted; do not manufacture direct binding.',recorded:layout?.recorded??null,sourceNotNewerThanLayout:Number.isFinite(recorded)&&latestSource<=recorded,probeNotNewerThanLayout:Number.isFinite(recorded)&&fs.statSync(probe).mtimeMs<=recorded,layoutReceiptSha256:hash(path.join(base,'p4-layout.json')),probeSha256:hash(probe)}
 return {status,checks,markers,phoneBinding}
}
export function finalize({desktopPath=null}={}){
 const issues=[],receipts={}
 const read=(name,required=true)=>{const file=path.join(base,name);if(!fs.existsSync(file)){if(required)issues.push('Missing '+name);return null}receipts[name]=hash(file);try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch(error){issues.push('Invalid JSON '+name+': '+error.message);return null}}
 const log=name=>{const file=path.join(base,name);if(!fs.existsSync(file)){issues.push('Missing '+name);return null}receipts[name]=hash(file);return parseLog(fs.readFileSync(file,'utf8'),name)}
 const commands=read('p4-commands.json'),layout=read('p4-layout.json'),previous=log('p0-full-test.log'),primary=log('p4-full-test.log')
 const full=commands?.commands?.find(c=>c.name==='full-test'),needsSupplement=full?.exit!==0
 const remaining=needsSupplement?log('p4-remaining-test.log'):null,isolated=needsSupplement?log('p4-story-ui-isolated.log'):null
 const comparison=previous&&primary?compareLogs(previous,primary,remaining,isolated):{status:'FAIL',errors:['Missing test logs']}
 const rows=Array.isArray(commands?.commands)?commands.commands:[]
 const expected=needsSupplement?['typecheck','full-test','story-ui-isolated','remaining-test','build','audit-check']:['typecheck','full-test','build','audit-check']
 for(const name of expected)if(rows.filter(r=>r.name===name).length!==1)issues.push('Missing/duplicate command '+name)
 for(const row of rows){
  const exactLogs={typecheck:'p4-typecheck.log','full-test':'p4-full-test.log','story-ui-isolated':'p4-story-ui-isolated.log','remaining-test':'p4-remaining-test.log',build:'p4-build.log','audit-check':'p4-audit-check.log'}
  if(!expected.includes(row.name)||row.log!==exactLogs[row.name]){issues.push('Unexpected command/log '+row.name);continue}
  const file=path.join(base,row.log)
  if(!fs.existsSync(file)||!row.logSha256||hash(file)!==row.logSha256)issues.push('Missing/changed raw log '+row.log)
 }
 const dispositions=rows.map(row=>{
  let disposition=row.exit===0&&!row.signal&&!row.error?'PASS':'FAIL'
  let reason=disposition==='PASS'?'Raw exit 0':'No nonzero exemption for this command'
  if(disposition==='FAIL'&&['full-test','story-ui-isolated'].includes(row.name)&&row.exit===1&&!row.signal&&!row.error){
   const parsed=row.name==='full-test'?primary:isolated
   const checks=parsed?.failures.filter(r=>r.kind==='check')??[]
   const onlyRegistered=checks.length>0&&checks.every(isJ16Failure)&&parsed?.errors.length===0&&parsed.failures.every(r=>isJ16Failure(r)||(r.kind==='chromium-summary'&&r.total-r.passed===checks.length))
   if(onlyRegistered&&comparison.status==='PASS'){
    disposition='J16_REGISTERED_NONZERO';reason=j16.reason
   }
  }
  return {name:row.name,command:row.command,exit:row.exit,signal:row.signal??null,error:row.error??null,disposition,reason}
 })
 const expectedCommands={typecheck:'pnpm typecheck','full-test':'pnpm test','story-ui-isolated':'pnpm test:story-ui',build:'pnpm build','audit-check':'node scripts/phone/audit-channels.mjs --check'}
 const scripts=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).scripts,chain=scripts.test.split(/\s*&&\s*/),marker=chain.findIndex(s=>/^pnpm (?:run )?test:story-ui$/.test(s))
 expectedCommands['remaining-test']=marker>=0?chain.slice(marker+1).join(' && '):null
 for(const row of rows)if(!expectedCommands[row.name]||row.command!==expectedCommands[row.name])issues.push('Command text mismatch '+row.name)
 if(previous&&primary){const observed=new Set([primary,...(remaining?[remaining]:[])].flatMap(p=>p.executed.map(r=>r.suite)));for(const r of previous.executed)if(!observed.has(r.suite))issues.push('Missing baseline executed suite '+r.suite)}
 const sourceNow=sourceHashes(),probeNow=probeHashes()
 const sourceChanges=hashDifferences(commands?.sourceHashes,sourceNow),probeChanges=hashDifferences(commands?.probeHashes,probeNow)
 if(!commands?.sourceStableDuringRun||commands?.sourceChangesDuringCommands?.length||sourceChanges.length)issues.push('Source stability unproven/changed')
 if(!commands?.probeStableDuringRun||commands?.probeChangesDuringCommands?.length||probeChanges.length)issues.push('Probe stability unproven/changed')
 const baselineChanges=Object.entries(immutableBaseline).filter(([f,sha])=>!fs.existsSync(path.join(base,f))||hash(path.join(base,f))!==sha).map(([f])=>f)
 if(baselineChanges.length||hashDifferences(immutableBaseline,commands?.baselineHashes).length||commands?.baselineChangesDuringCommands?.length)issues.push('Immutable baseline mismatch')
 const requiredLayout=['A-01-empty','A-01-conversation','A-02','A-03','A-04','A-05-empty','A-05-conversation','A-06','A-07','A-08','A-11','A-12','F-08-visualViewport-fallback','breakpoint-720-721-768']
 const layoutRows=Array.isArray(layout?.checks)?layout.checks:[]
 for(const id of requiredLayout)if(layoutRows.filter(r=>r.id===id&&r.status==='PASS').length!==1)issues.push('Layout missing/non-PASS '+id)
 for(const row of layoutRows)if(row.id!=='A-09'&&row.status!=='PASS')issues.push('Layout failure '+row.id)
 if(layout?.status!=='PASS'||!Array.isArray(layout?.errors)||layout.errors.length)issues.push('Layout receipt non-PASS/incomplete')
 // A07 real Markdown images are sanitized by the existing rendering contract.
 // CSS-only injected image geometry is not the required real-message E2E proof.
 const a07={status:'PARTIAL',observedImageCoverage:layoutRows.find(r=>r.id==='A-07')?.imageCoverage??null,reason:'Real Markdown message image is sanitized (MARKDOWN_TAGS excludes img / attributes exclude src); manually injected same-origin image proves CSS geometry only. Contract deviation/J registration required.'}
 const screenshotRows=Array.isArray(layout?.screenshots)?layout.screenshots:[]
 const expectedScreens=['p4-390-empty','p4-390-drawer','p4-390-conversation','p4-390-keyboard-resized','p4-390-long-content','p4-320-conversation','p4-320-drawer','p4-320-empty']
 const screenshotIntegrity=[]
 for(const prefix of expectedScreens){
  const matches=screenshotRows.filter(r=>r.filename===prefix+'-grid.png'),shot=matches[0]
  if(matches.length!==1||shot?.gate?.status!=='PASS'||shot?.gate?.hash!==true||shot?.gate?.bounds!==true||!Number.isInteger(shot?.gate?.controls)||shot.gate.controls<1||!Array.isArray(shot?.locators)||shot.locators.length===0)issues.push('Missing/invalid P4.9 gate '+prefix)
  for(const item of [shot,shot?.clean]){
   const valid=item&&typeof item.filename==='string'&&path.basename(item.filename)===item.filename&&/^[a-f0-9]{64}$/.test(item.sha256??'')
   const file=valid?path.join(base,item.filename):null,ok=!!file&&fs.existsSync(file)&&hash(file)===item.sha256
   if(!ok)issues.push('Screenshot SHA missing/changed '+(item?.filename??prefix))
   screenshotIntegrity.push({filename:item?.filename??prefix,sha256:item?.sha256??null,verified:ok})
  }
 }
 if(layout?.exit!==0)issues.push('Layout raw exit is not 0')
 let desktop={status:'PENDING',reason:'Independent desktop strict receipt path pending'}
 if(desktopPath){const file=path.resolve(desktopPath);if(!fs.existsSync(file))issues.push('Missing desktop strict receipt');else{receipts[file]=hash(file);try{desktop=desktopStrictAdapter(JSON.parse(fs.readFileSync(file,'utf8')),{evidencePath:file,sourceNow})}catch(error){issues.push('Invalid desktop receipt: '+error.message)}}}
 const freshness=buildFreshness(sourceNow,layout)
 if(freshness.status!=='PASS')issues.push('Build freshness/markers failed')
 const failed=issues.length>0||comparison.status!=='PASS'||dispositions.some(r=>r.disposition==='FAIL')||desktop.status==='FAIL'
 const machineStatus=failed?'FAIL':desktop.status!=='PASS'||a07.status!=='PASS'?'PARTIAL':'PASS'
 const record={schemaVersion:1,draft:desktop.status==='PENDING',status:machineStatus,recorded:new Date().toISOString(),machineCriteria:{status:machineStatus,issues,commandDispositions:dispositions,testDifference:comparison.status,layout:layout?.status??'MISSING',buildFreshness:freshness,screenshotIntegrity,A07:a07,desktopStrict:desktop},phaseExit:{status:'BLOCKED',humanGate:{id:'H-10',status:'PENDING',reason:'Real Android keyboard; desktop emulation does not close mandatory human gate'},additionalBlockers:['A-07 original image contract deviation requires J registration','Phone layout has retrospective source/bundle binding only',...(desktop.status==='PASS'?[]:['Desktop strict evidence '+desktop.status])],eligible:false},rawCommands:rows,rawNonzeroCommands:rows.filter(r=>r.exit!==0||r.signal||r.error),comparison,sourceHashes:commands?.sourceHashes??{},probeHashes:{captured:commands?.probeHashes??{},finalizer:{'scripts/phone/finalize-phase4.mjs':hash(fileURLToPath(import.meta.url))}},sourceStable:{duringRun:commands?.sourceStableDuringRun===true,sinceVerification:!sourceChanges.length,changes:sourceChanges},probeStable:{duringRun:commands?.probeStableDuringRun===true,sinceVerification:!probeChanges.length,changes:probeChanges},baselineImmutable:{expectedHashes:immutableBaseline,changes:baselineChanges},receiptHashes:receipts,j16,decision:'Machine evidence and Phase exit are separate. Raw pnpm test exit is never rewritten. A07 stays partial and H10 pending; desktop strict follows independent exact evidence.'}
 return record
}
function main(){
 const args=process.argv.slice(2),desktopIndex=args.indexOf('--desktop-strict'),desktopPath=desktopIndex>=0?args[desktopIndex+1]:null
 if(desktopIndex>=0&&(!desktopPath||desktopPath.startsWith('--')))throw Error('--desktop-strict requires an explicit evidence path')
 const allowed=new Set(['--write','--desktop-strict',...(desktopPath?[desktopPath]:[])])
 if(args.some(a=>!allowed.has(a)))throw Error('Usage: finalize-phase4.mjs [--desktop-strict PATH] [--write]')
 const record=finalize({desktopPath})
 if(args.includes('--write'))fs.writeFileSync(path.join(base,'p4-final.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify(record,null,2))
 // Exit 0 requires the Phase exit as well: H10 pending currently guarantees 1.
 process.exitCode=record.machineCriteria.status==='PASS'&&record.phaseExit.eligible?0:1
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
