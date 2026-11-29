/** Exact desktop bitmap comparison; no windows or live userData. */
const {app,nativeImage}=require('electron')
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto')
const base=path.resolve(__dirname,'../../../DOC/agent--ST桥接重构/task-手机连接/baseline')
const sha=b=>createHash('sha256').update(b).digest('hex')
app.whenReady().then(()=>{
  const rows=[]
  for(const theme of ['','dark-']){
    const beforeDir=path.join(base,'p4-desktop-'+theme+'before'),afterDir=path.join(base,'p4-desktop-'+theme+'after')
    for(const file of fs.readdirSync(beforeDir).filter(n=>/^ui-(?:clean|map)-v\d+-.*\.png$/.test(n))){
      const before=fs.readFileSync(path.join(beforeDir,file)),after=fs.readFileSync(path.join(afterDir,file))
      const a=nativeImage.createFromBuffer(before),b=nativeImage.createFromBuffer(after),aa=a.toBitmap(),bb=b.toBitmap()
      let changedPixels=0;for(let i=0;i<Math.max(aa.length,bb.length);i+=4)if(aa[i]!==bb[i]||aa[i+1]!==bb[i+1]||aa[i+2]!==bb[i+2]||aa[i+3]!==bb[i+3])changedPixels++
      rows.push({theme:theme?'dark':'light',file,beforeSha256:sha(before),afterSha256:sha(after),beforeSize:a.getSize(),afterSize:b.getSize(),changedPixels})
    }
  }
  const result={status:rows.length>=16&&rows.every(r=>r.changedPixels===0)?'PASS':'FAIL',rows}
  const dest=path.join(base,'p4-desktop-pixels.json');if(fs.existsSync(dest))fs.copyFileSync(dest,dest+'.attempt-'+Date.now())
  fs.writeFileSync(dest,JSON.stringify(result,null,2)+'\n')
  app.exit(result.status==='PASS'?0:1)
}).catch(error=>{fs.writeFileSync(path.join(base,'p4-desktop-error.txt'),error.stack);app.exit(1)})
