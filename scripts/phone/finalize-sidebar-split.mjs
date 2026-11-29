#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {root,base,hash,sourceHashes,immutableBaseline} from './verify-phase4.mjs'
if(!process.argv.includes('--run'))throw Error('Explicit --run required')
const read=f=>JSON.parse(fs.readFileSync(path.join(base,f),'utf8'))
const sidebar=read('p43-sidebar.json'),commands=read('p43-commands.json'),before=read('p43-before.json'),audit=read('p43-audit-reconciliation.json'),current=sourceHashes()
const changed=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k])
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version.split('.')[0]
const mapLog=fs.readFileSync(path.join(base,'p43-ui-map.log'),'utf8'),mapIndex=JSON.parse(fs.readFileSync(path.join(root,'docs/ui/ui-map-v'+version+'.json'),'utf8'))
const mapPass=mapLog.split(String.fromCharCode(10)).filter(line=>line.startsWith('PASS P4.9 grid hash/controls/bounds ')).map(line=>line.slice('PASS P4.9 grid hash/controls/bounds '.length).trim())
const mapFiles=fs.readdirSync(path.join(root,'docs/ui')).filter(f=>new RegExp('^ui-(map|clean)-v'+version+'.*[.](png|json)$').test(f)).map(f=>({path:'docs/ui/'+f,sha256:hash(path.join(root,'docs/ui',f))}))
const checks=sidebar.checks.map(r=>({id:r.id,status:r.status,error:r.error??null}))
const desktop=sidebar.desktop.map(r=>({theme:r.theme,view:r.view,status:r.status,AA:r.negativeBefore??null,AB:r.beforeAfter??null,BB:r.negativeAfter??null,error:r.error??null}))
const artifactMatch=Object.entries(sidebar.artifacts??{}).filter(([f])=>path.resolve(f).startsWith(path.resolve(root)+path.sep)).map(([f,v])=>({path:f,testedSha256:v.sha256,currentSha256:fs.existsSync(f)?hash(f):null,matches:fs.existsSync(f)&&hash(f)===v.sha256}))
const evidence=['p43-before.json','p43-sidebar.json','p43-commands.json','p43-audit-reconciliation.json','p43-build.log','p43-ui-map.log'].map(f=>({path:f,sha256:hash(path.join(base,f))}))
const result={schemaVersion:1,status:'STOPPED_A07',recorded:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),node:process.version,
 reason:'PHASE-4.3 section 6 condition 4: strict desktop body pixel gate is red; no tolerance or criterion change.',
 acceptance:{attempt:sidebar.attempt,receiptStatus:sidebar.status,checks,desktop,phone:'A-06 failed at CDP setDeviceMetricsOverride before touch; no phone verdict or locator capture',notFinalSourceProof:artifactMatch.some(x=>!x.matches)},
 commands:{status:commands.status,rows:commands.commands,fullTestExit:commands.rawFullTestExit,suites:commands.comparison.combinedSuites,cases:commands.comparison.combinedCases,comparison:commands.comparison.status,build:{exit:0,job:'bash-3f81e2ba73e14d0c',log:'p43-build.log'},sourceChangesDuringCommands:commands.sourceChanges,sourceChangesSinceCommands:changed(commands.sourceHashes,current)},
 audit:{status:audit.status,receipt:'p43-audit-reconciliation.json'},
 locators:{command:'env -u ELECTRON_RUN_AS_NODE pnpm ui:map --all --verify-p49',exit:0,passed:mapPass.length,views:mapPass,indexed:Object.keys(mapIndex.views??{}).length,repair:read('p43-map-index-repair.json'),files:mapFiles},
 provenance:{sourceChangesSinceBefore:changed(before.sourceHashes,current),currentSourceHashes:current,testedAndCurrentArtifacts:artifactMatch,buildArtifacts:['out/main/index.js','out/preload/index.js','out/renderer/index.html'].map(f=>({path:f,sha256:hash(path.join(root,f))})),baselineStable:Object.entries(immutableBaseline).every(([f,h])=>hash(path.join(base,f))===h),evidence},
 limitations:['A-06 touch and 390x844 complete rows remain unverified','A-07 contains both nonzero A/B body pixels and nonzero negative controls; no causal claim','Acceptance ran before the ResizeObserver-host fallback build; commands and locators bind current source','H-05 remains optional pending human observation; H-10 remains pending physical Android verification','No commit or push; no later phase started by this execution']}
fs.writeFileSync(path.join(base,'p43-final.json'),JSON.stringify(result,null,2)+String.fromCharCode(10))
console.log(JSON.stringify({status:result.status,fullTestExit:result.commands.fullTestExit,suites:result.commands.suites,cases:result.commands.cases,maps:result.locators.passed,indexed:result.locators.indexed,baselineStable:result.provenance.baselineStable,sourceChangesSinceCommands:result.commands.sourceChangesSinceCommands,artifactMatch},null,2))
