import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {root,base,sourceHashes,hash,immutableBaseline} from './verify-phase4.mjs'
const dest=path.join(base,'p43-build-before')
if(fs.existsSync(dest))throw Error('Prechange evidence already exists')
fs.mkdirSync(dest)
for(const part of ['renderer','preload','main'])fs.cpSync(path.join(root,'out',part),path.join(dest,part),{recursive:true,errorOnExist:true,force:false})
const files=['src/shared/types.ts','src/shared/constants.ts','src/main/features/settings/settingsStore.ts','src/renderer/src/components/Sidebar.tsx','src/renderer/src/styles/global.css']
for(const file of files){const to=path.join(dest,'source',file);fs.mkdirSync(path.dirname(to),{recursive:true});fs.copyFileSync(path.join(root,file),to,fs.constants.COPYFILE_EXCL)}
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)])
const receipt={at:new Date().toISOString(),sourceHashes:sourceHashes(),buildHashes:Object.fromEntries(walk(dest).map(f=>[path.relative(dest,f).replaceAll('\\','/'),hash(f)])),baselineStable:Object.entries(immutableBaseline).every(([f,h])=>hash(path.join(base,f))===h)}
fs.writeFileSync(path.join(base,'p43-before.json'),JSON.stringify(receipt,null,2)+'\n')
console.log(JSON.stringify({snapshot:dest,files:Object.keys(receipt.buildHashes).length,baselineStable:receipt.baselineStable}))
