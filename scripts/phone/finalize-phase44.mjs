import fs from 'node:fs'
import path from 'node:path'
import {root,base,hash,sourceHashes,immutableBaseline,hashDifferences,parseLog,compareLogs} from './verify-phase4.mjs'
const read=f=>JSON.parse(fs.readFileSync(path.join(base,f),'utf8'))
const card=read('p44-card.json'),commands=read('p44-commands.json'),map=read('p44-map.json'),audit=read('p44-audit-refresh.json')
const sources=sourceHashes(),sourceChanges=hashDifferences(commands.sourceHashes,sources),finalChecks=read('p44-final-checks.json')
const finalSourceChanges=hashDifferences(finalChecks.sourceHashes,sources)
const supplemental=read('p44-after-p49.json')
const combinedComparison=compareLogs(parseLog(fs.readFileSync(path.join(base,'p0-full-test.log'),'utf8'),'p0-full-test.log'),parseLog(fs.readFileSync(path.join(base,'p44-full-test.log'),'utf8'),'p44-full-test.log'),parseLog(fs.readFileSync(path.join(base,'p44-after-p49.log'),'utf8'),'p44-after-p49.log'))
const criteria=Object.fromEntries(['A-01','A-02','A-03','A-04'].map(id=>[id,card.checks.find(c=>c.id==='P44-'+id)?.status??'MISSING']))
criteria['A-02']=criteria['A-02']==='PASS'&&card.checks.find(c=>c.id==='F-disable')?.status==='PASS'?'PASS':'FAIL'
criteria['A-05']=commands.status
const issues=[]
if(commands.status!=='PASS')issues.push('A-05 original commands failed; raw full test exit '+commands.rawFullTestExit)
if(combinedComparison.status!=='PASS')issues.push('Non-J16 failure remains after skipped-suite supplementation')
if(finalChecks.status!=='PASS'||finalSourceChanges.length)issues.push('Final source checks failed or drifted')
if(card.status!=='PASS'||card.exit!==0)issues.push('Card probe failed')
if(map.status!=='PASS'||audit.status!=='PASS')issues.push('Map/audit failed')
if(sourceChanges.length)issues.push('Source changed after commands')
const baseline=Object.entries(immutableBaseline).map(([file,expected])=>({file,expected,actual:hash(path.join(base,file))}))
if(baseline.some(b=>b.expected!==b.actual))issues.push('Frozen baseline changed')
const images=card.screenshots.map(s=>({file:path.basename(s.file),expected:s.sha256,actual:hash(s.file)}))
if(images.some(i=>i.expected!==i.actual))issues.push('Image hash mismatch')
const probeSources=Object.entries(card.sourceHashes).map(([file,expected])=>({file,expected,actual:hash(path.join(root,file))}))
if(probeSources.some(s=>s.expected!==s.actual))issues.push('Probe source/build drift')
const newestSource=Math.max(...Object.keys(sources).map(f=>fs.statSync(path.join(root,f)).mtimeMs))
const artifacts=['out/main/index.js','out/preload/index.js','out/renderer/index.html'].map(file=>({file,mtime:fs.statSync(path.join(root,file)).mtimeMs,sha256:hash(path.join(root,file))}))
if(artifacts.some(a=>a.mtime<newestSource))issues.push('Build older than source')
const status=issues.length||Object.values(criteria).some(s=>s!=='PASS')?'BLOCKED_A05':'PASS'
const result={status,criteria,issues,rawFullTestExit:commands.rawFullTestExit,comparison:commands.comparison.status,combinedComparison,supplemental,finalChecks,finalSourceChanges,sourceChanges,sourceHashes:sources,probeSources,baseline,images,artifacts,newestSource,evidence:['p44-card.json','p44-commands.json','p44-map.json','p44-audit-refresh.json','p44-final-checks.json','p44-after-p49.json'].map(file=>({file,sha256:hash(path.join(base,file))})),human:{mandatoryThisPhase:false,H05:'Optional address readability, pending human',H10:'Pending, not closed by P4.4'},nextPhaseStarted:false,at:new Date().toISOString()}
fs.writeFileSync(path.join(base,'p44-final.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status,criteria,issues,rawFullTestExit:result.rawFullTestExit}));process.exitCode=status==='PASS'?0:1
