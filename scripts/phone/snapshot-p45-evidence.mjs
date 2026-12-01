import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {execFileSync} from 'node:child_process'
const root=process.cwd();const sha=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const paths=execFileSync('git',['diff','--name-only'],{encoding:'utf8'}).trim().split(/\r?\n/).filter(Boolean).concat(['src/renderer/src/phone/usePhoneChannel.ts','src/shared/phoneChannels.generated.ts','scripts/phone/probe-phone-ui-cancel.mjs','scripts/phone/probe-phone-features.mjs','scripts/phone/probe-phone-channel-ui.mjs','scripts/phone/probe-phone-a09-fixed.mjs','scripts/phone/probe-phone-export-supplement.mjs','scripts/phone/probe-phone-confirmations.mjs'])
const sources=[...new Set(paths)].filter(p=>fs.existsSync(p)&&fs.statSync(p).isFile()).map(p=>({path:p,sha256:sha(p)}))
const artifacts=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.(js|css)$/.test(e.name))artifacts.push({path:path.relative(root,p),sha256:sha(p)})}};walk('out/renderer');walk('out/preload');walk('out/main')
const output=path.resolve('../DOC/agent--ST桥接重构/task-手机连接/baseline/p45-source-binding.json');fs.writeFileSync(output,JSON.stringify({at:new Date().toISOString(),head:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sources,artifacts,scope:'Final implementation and final built renderer binding; prior full-test and desktop-map timing documented in p45-commands.json; no Git commit created'},null,2)+'\n');console.log(JSON.stringify({output,sources:sources.length,artifacts:artifacts.length}))
