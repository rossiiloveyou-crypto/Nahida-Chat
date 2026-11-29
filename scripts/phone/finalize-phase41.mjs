#!/usr/bin/env node
/** Aggregates completed receipts; A-06 remains FAIL, no threshold changes. */
import fs from 'node:fs'
import path from 'node:path'
import {root,base,hash,sourceHashes,immutableBaseline,hashDifferences} from './verify-phase4.mjs'
const read=f=>JSON.parse(fs.readFileSync(path.join(base,f),'utf8'))
const card=read('p41-card.json'),desktop=read('p41-desktop.json'),diagnosis=read('p41-desktop-diagnosis.json'),commands=read('p41-commands.json')
const hashes=sourceHashes(),changes=hashDifferences(commands.sourceHashes,hashes)
const baseline=Object.entries(immutableBaseline).map(([file,expected])=>({file,expected,actual:hash(path.join(base,file))})),sameBackend=['main/index.js','preload/index.js'].map(file=>({file,before:hash(path.join(base,'p41-build-before',file)),current:hash(path.join(root,'out',file))}))
const freshness=['main/index.js','preload/index.js','renderer/index.html'].map(file=>({file,sha256:hash(path.join(root,'out',file)),mtime:fs.statSync(path.join(root,'out',file)).mtimeMs}))
const evidence=['p41-card.json','p41-desktop.json','p41-desktop-diagnosis.json','p41-commands.json'].map(file=>({file,sha256:hash(path.join(base,file))}))
const imageIntegrity=card.screenshots.map(s=>({file:path.basename(s.file),expected:s.sha256,actual:hash(s.file)}))
const criteria=Object.fromEntries(['A-01','A-02','A-03','A-04','A-05'].map(id=>[id,card.checks.find(c=>c.id===id)?.status??'MISSING']))
criteria['A-06']='FAIL';criteria['A-07']=commands.status
const issues=[]
if(card.status!=='PASS'||card.exit!==0)issues.push('Card probe not passed')
if(changes.length)issues.push('Source changed after command verification')
if(baseline.some(b=>b.actual!==b.expected))issues.push('Frozen baseline changed')
if(sameBackend.some(b=>b.before!==b.current))issues.push('Main/preload changed against pre-work build')
if(imageIntegrity.some(i=>i.actual!==i.expected))issues.push('Card screenshot hash mismatch')
const result={status:'STOPPED_A06',accepted:false,criteria,stopCondition:'PHASE-4.1 §六.3: other settings pages pixels changed',cardStatus:card.status,commandsStatus:commands.status,rawFullTestExit:commands.rawFullTestExit,desktopStatus:desktop.status,desktopObservedCoverage:{light:true,dark:false,reason:'dark-labelled images visually verified as light; no dark coverage claimed'},diagnosis:{outsideSidebar:diagnosis.rows.map(r=>({route:r.route,theme:r.theme,outsideSidebar:r.outsideSidebar})),rule:'Localization only, never turns A-06 green'},issues,sourceChanges:changes,sourceHashes:hashes,evidence,baseline,sameBackend,freshness,imageIntegrity,human:{phase41HasMandatoryItem:false,H10:'PENDING, never machine-closed'},nextPhaseStarted:false,at:new Date().toISOString()}
fs.writeFileSync(path.join(base,'p41-final.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,criteria,issues,rawFullTestExit:result.rawFullTestExit,sameBackend:sameBackend.every(b=>b.before===b.current)},null,2));process.exitCode=issues.length?1:0
