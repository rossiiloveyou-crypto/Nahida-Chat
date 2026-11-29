"""Offline exact RGBA diagnostics; never masks or changes A09 results."""
from pathlib import Path
from PIL import Image, ImageChops
from collections import Counter, deque
import json, hashlib, sys
BASE=Path(__file__).resolve().parents[3]/'DOC/agent--ST桥接重构/task-手机连接/baseline'
OUT=BASE/'p4-desktop-forensics'
OUT.mkdir(exist_ok=True)
def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
def compare(a,b,stem):
    ia,ib=Image.open(a).convert('RGBA'),Image.open(b).convert('RGBA')
    row={'before':str(a),'after':str(b),'beforeSha256':sha(a),'afterSha256':sha(b),'beforeSize':ia.size,'afterSize':ib.size}
    if ia.size!=ib.size: return dict(row,status='FAIL',reason='dimension mismatch')
    w,h=ia.size; aa,bb=ia.tobytes(),ib.tobytes(); changed=[]; mags=Counter(); colors=Counter(); xs=Counter(); ys=Counter()
    for off in range(0,len(aa),4):
        av,bv=aa[off:off+4],bb[off:off+4]
        if av==bv: continue
        x=(off//4)%w; y=(off//4)//w; changed.append((x,y)); xs[x]+=1;ys[y]+=1
        mags[max(abs(a-b) for a,b in zip(av,bv))]+=1
        colors[(tuple(av),tuple(bv))]+=1
    row.update(changedPixels=len(changed),status='PASS' if not changed else 'FAIL',maxChannelDelta=max(mags,default=0),deltaHistogram=dict(sorted(mags.items())),topRows=ys.most_common(12),topColumns=xs.most_common(12),topColorPairs=[{'before':a,'after':b,'pixels':n} for (a,b),n in colors.most_common(12)])
    if changed:
        box=(min(xs),min(ys),max(xs)+1,max(ys)+1);row['bbox']=box
        if len(changed)<100:row['exactPixels']=[{'xy':[x,y],'before':list(ia.getpixel((x,y))),'after':list(ib.getpixel((x,y)))} for x,y in changed]
        remaining=set(changed); components=[]
        while remaining:
            q=[remaining.pop()]; group=[]
            while q:
                x,y=q.pop();group.append((x,y))
                for p in ((x-1,y),(x+1,y),(x,y-1),(x,y+1),(x-1,y-1),(x+1,y-1),(x-1,y+1),(x+1,y+1)):
                    if p in remaining:remaining.remove(p);q.append(p)
            components.append({'pixels':len(group),'bbox':[min(p[0] for p in group),min(p[1] for p in group),max(p[0] for p in group)+1,max(p[1] for p in group)+1]})
        row['components']=sorted(components,key=lambda c:-c['pixels'])[:30]
        mask=Image.new('RGB',ia.size);mask.putdata([(255,0,255) if aa[o:o+4]!=bb[o:o+4] else (0,0,0) for o in range(0,len(aa),4)])
        mask.save(OUT/(stem+'-diff.png'))
        pad=12; crop=(max(0,box[0]-pad),max(0,box[1]-pad),min(w,box[2]+pad),min(h,box[3]+pad))
        for label,im in [('before',ia),('after',ib)]:im.crop(crop).save(OUT/(stem+'-'+label+'-crop.png'))
    return row

def changes(a,b,p=''):
    if type(a)!=type(b):return [{'path':p,'before':a,'after':b}]
    if isinstance(a,dict):
        out=[]
        for k in sorted(a.keys()|b.keys()):
            if k.endswith('Sha256'):continue
            out+=changes(a.get(k),b.get(k),p+'/'+k)
        return out
    if isinstance(a,list):
        if len(a)!=len(b):return [{'path':p+'/length','before':len(a),'after':len(b)}]
        return [d for i,(x,y) in enumerate(zip(a,b)) for d in changes(x,y,p+'/'+str(i))]
    return [] if a==b else [{'path':p,'before':a,'after':b}]
rows=[]; metadata=[]
expectedFiles=sorted('ui-'+kind+'-v1-'+view+'.png' for kind in ['clean','map'] for view in ['chat-empty','chat-agent','chat-conversation','chat-story-drawer'])
fileSets=[]
for theme in ['light','dark']:
    for kind,left,right in [('AA','anchor-1','anchor-2'),('AB','anchor-1','current-1'),('BB','current-1','current-2'),('AB-repeat','anchor-2','current-2')]:
        ad=OUT/('final-window-'+theme)/left;bd=OUT/('final-window-'+theme)/right
        if not (ad.exists() and bd.exists()):
            rows.append({'theme':theme,'kind':kind,'status':'MISSING','before':str(ad),'after':str(bd)});continue
        fileSets.append({'theme':theme,'kind':kind,'beforeExact':sorted(p.name for p in ad.glob('ui-*-v1-*.png'))==expectedFiles,'afterExact':sorted(p.name for p in bd.glob('ui-*-v1-*.png'))==expectedFiles})
        for a in sorted(ad.glob('ui-*-v1-*.png')):
            if not (bd/a.name).exists():
                rows.append({'theme':theme,'kind':kind,'file':a.name,'status':'MISSING'});continue
            r=compare(a,bd/a.name,'matrix-'+theme+'-'+kind+'-'+a.stem);r.update(theme=theme,kind=kind,file=a.name);rows.append(r)
    for build in ['anchor','current']:
        for repeat in [1,2]:
            p=OUT/('final-window-'+theme)/(build+'-'+str(repeat))/'forensic-captures.json'
            if p.exists():
                m=json.loads(p.read_text(encoding='utf8'));metadata.append({'path':str(p),'captureCount':len(m['captures']),'allStable':all(c['stable'] for c in m['captures']),'viewports':sorted(set(tuple(c['state']['viewport']) for c in m['captures'])),'dprs':sorted(set(c['state']['dpr'] for c in m['captures']))})
result={'status':'PASS' if len(rows)==64 and all(r['status']=='PASS' for r in rows) and len(metadata)==8 and all(m['allStable'] and m['dprs']==[1] and m['viewports']==[(1280,860)] for m in metadata) and len(fileSets)==8 and all(s['beforeExact'] and s['afterExact'] for s in fileSets) else 'FAIL','strictRule':'64 complete RGBA image comparisons; zero tolerance; AA/AB/BB/AB-repeat; every capture >=3 consecutive equal bitmap frames.','rows':rows,'captureMetadata':metadata,'exactFileSets':fileSets}
(OUT/'strict-final-window-analysis.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':result['status'],'count':len(rows),'failures':[{k:r[k] for k in ['theme','kind','file','status','changedPixels','maxChannelDelta'] if k in r} for r in rows if r['status']!='PASS'],'captureMetadata':metadata},ensure_ascii=True,indent=2))