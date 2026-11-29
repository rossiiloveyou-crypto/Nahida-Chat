const {spawnSync}=require('node:child_process')
const path=require('node:path'),fs=require('node:fs')
const root=path.resolve(__dirname,'../..')
const base=path.resolve(root,'../DOC/agent--ST桥接重构/task-手机连接/baseline/p4-desktop-forensics')
const electron=require('electron')
const matrix=[]
for(const theme of ['light','dark']) for(const build of ['anchor','current']) for(const repeat of [1,2]) {
 const label='software1-'+theme+'-'+build+'-'+repeat
 const out=path.join(base,label)
 const args=[path.join(__dirname,'capture-phase4-desktop-forensics.cjs'),'--build='+path.join(base,'build-'+build),'--out='+out,'--userdata='+path.join(root,'.p4-forensic-user-'+label),'--theme='+theme,'--only=chat-empty,chat-agent,chat-conversation,chat-story-drawer']
 const env={...process.env};delete env.ELECTRON_RUN_AS_NODE
 const result=spawnSync(electron,args,{cwd:root,env,encoding:'utf8',timeout:150000,windowsHide:false})
 matrix.push({label,build,theme,repeat,status:result.status,error:result.error?.message??null,stdout:result.stdout??'',stderr:result.stderr??'',out})
 fs.writeFileSync(path.join(base,'capture-matrix-log.json'),JSON.stringify(matrix,null,2))
 console.log(label+' exit='+result.status+' '+(result.error?.message??''))
 if(result.status!==0) process.exit(result.status??2)
}
