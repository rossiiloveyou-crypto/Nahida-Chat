/** P4.3 host settings boundary: old files, partial writes, invalid numbers and fresh-store reload. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const require=createRequire(import.meta.url),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nc-sidebar-settings-'))
const entry=path.join(root,'node_modules/.pnpm'),name=fs.readdirSync(entry).find(n=>n.startsWith('esbuild@'))
const esbuild=require(path.join(entry,name,'node_modules/esbuild/lib/main.js'))
const stub=path.join(dir,'electron.cjs'),bundle=path.join(dir,'settings.cjs'),file=path.join(dir,'settings.json')
fs.writeFileSync(stub,'module.exports={app:{getPath:()=>'+JSON.stringify(dir)+',getAppPath:()=>'+JSON.stringify(root)+',isPackaged:false},safeStorage:{isEncryptionAvailable:()=>false},shell:{openPath:async()=>""}}')
await esbuild.build({entryPoints:[path.join(root,'src/main/features/settings/settingsStore.ts')],bundle:true,platform:'node',format:'cjs',outfile:bundle,alias:{'@shared':path.join(root,'src/shared'),electron:stub},logLevel:'silent'})
const {SettingsStore}=require(bundle),rows=[]
const check=(label,fn)=>{fn();rows.push({label,status:'PASS'});console.log('PASS '+label)}
try {
 fs.writeFileSync(file,JSON.stringify({appearance:{theme:'dark'}}))
 const store=new SettingsStore()
 check('old settings with no ratio keep theme and use .45',()=>assert.deepEqual(store.get().appearance,{theme:'dark',storiesRatio:0.45}))
 check('ratio persists through actual settings.json and a fresh store',()=>{store.save({appearance:{storiesRatio:0.6}});assert.equal(JSON.parse(fs.readFileSync(file)).appearance.storiesRatio,0.6);assert.deepEqual(new SettingsStore().get().appearance,{theme:'dark',storiesRatio:0.6})})
 check('theme-only save preserves ratio',()=>assert.deepEqual(store.save({appearance:{theme:'light'}}).appearance,{theme:'light',storiesRatio:0.6}))
 check('ratio-only save preserves theme',()=>assert.deepEqual(store.save({appearance:{storiesRatio:0.4}}).appearance,{theme:'light',storiesRatio:0.4}))
 for(const [value,expected] of [[-5,0.25],[5,0.75],[NaN,0.45],[Infinity,0.45],[null,0.45],['0.6',0.45]])check('save normalizes '+String(value),()=>{assert.equal(store.save({appearance:{storiesRatio:value}}).appearance.storiesRatio,expected);assert.equal(new SettingsStore().get().appearance.storiesRatio,expected)})
 for(const [value,expected] of [[-1,0.25],[2,0.75],[null,0.45],['bad',0.45]])check('load normalizes '+String(value),()=>{fs.writeFileSync(file,JSON.stringify({appearance:{theme:'system',storiesRatio:value}}));assert.deepEqual(new SettingsStore().get().appearance,{theme:'system',storiesRatio:expected})})
 console.log(JSON.stringify({status:'PASS',checks:rows.length}))
} finally { fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100}) }
