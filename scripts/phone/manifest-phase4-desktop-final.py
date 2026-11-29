from pathlib import Path
import hashlib,json,subprocess,sys
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT.parent/'DOC/agent--ST桥接重构/task-手机连接/baseline/p4-desktop-forensics'
def hashfile(p): return hashlib.sha256(p.read_bytes()).hexdigest()
result={'anchorCommit':'872c40dfd0542999e2b80fa0104faafaad1d6598','softwareCaptureParameters':{'viewport':[1280,860],'dpr':1,'gpu':'disabled using app.disableHardwareAcceleration','stableRequirement':'3 consecutive complete bitmap hashes equal','fontImagesReady':True,'animationsMasked':False,'pixelMask':False,'tolerance':0},'builds':{},'sources':{}}
for build in ['anchor','current-final']:
    directory=BASE/('build-'+build)
    result['builds'][build]={p.relative_to(directory).as_posix():{'bytes':p.stat().st_size,'sha256':hashfile(p)} for p in sorted(directory.rglob('*')) if p.is_file()}
for p in sorted((ROOT/'src/renderer').rglob('*')):
    if p.is_file():result['sources'][p.relative_to(ROOT).as_posix()]=hashfile(p)
result['sameMain']=result['builds']['anchor']['main/index.js']['sha256']==result['builds']['current-final']['main/index.js']['sha256']
result['samePreload']=result['builds']['anchor']['preload/index.js']['sha256']==result['builds']['current-final']['preload/index.js']['sha256']
(BASE/'build-manifest-final.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'sameMain':result['sameMain'],'samePreload':result['samePreload'],'sourceCount':len(result['sources']),'artifactCount':{k:len(v) for k,v in result['builds'].items()}},indent=2))