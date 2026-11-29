const {spawnSync}=require('node:child_process')
const path=require('node:path'),fs=require('node:fs')
const root=path.resolve(__dirname,'../..'),base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline/p4-desktop-forensics')
const results=[]
for(const theme of ['light','dark']) {
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
 const out=path.join(base,'same-window-'+theme)
 const result=spawnSync(require('electron'),[path.join(__dirname,'capture-phase4-desktop-same-window.cjs'),'--build='+path.join(base,'build-anchor'),'--out='+out,'--userdata='+path.join(root,'.p4-forensic-user-same-window-'+theme),'--theme='+theme,'--only=chat-empty,chat-agent,chat-conversation,chat-story-drawer'],{cwd:root,env,encoding:'utf8',timeout:240000})
 results.push({theme,status:result.status,error:result.error?.message??null,stdout:result.stdout??'',stderr:result.stderr??''})
 fs.writeFileSync(path.join(base,'same-window-log.json'),JSON.stringify(results,null,2))
 console.log(theme+' exit='+result.status)
 if(result.status!==0)process.exit(result.status??2)
}
