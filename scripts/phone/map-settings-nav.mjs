import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url),env={...process.env};delete env.ELECTRON_RUN_AS_NODE
const views=[{hash:'/settings/models',name:'phone-settings-models'},{hash:'/settings/phone',name:'phone-settings-phone'}]
const args=['scripts/phone/capture-settings-map.cjs','--views='+JSON.stringify(views),'--only='+views.map(v=>v.name).join(','),'--size=390x844','--out=docs/ui/phone-settings-390','--verify-p49']
const result=spawnSync(require('electron'),args,{env,stdio:'inherit',timeout:120000});process.exitCode=result.status??1
