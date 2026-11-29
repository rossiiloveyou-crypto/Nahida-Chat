from pathlib import Path
from PIL import Image
import json
BASE=Path(__file__).resolve().parents[3]/'DOC/agent--ST桥接重构/task-手机连接/baseline/p4-desktop-forensics'
rows=[]
for kind,left,right in [('AA','anchor-1','anchor-2'),('AB','anchor-1','current-1')]:
    a=BASE/('software1-light-'+left);b=BASE/('software1-light-'+right)
    for p in sorted(a.glob('ui-*-v1-*.png')):
        q=b/p.name
        if not q.exists():continue
        ia,ib=Image.open(p).convert('RGBA'),Image.open(q).convert('RGBA');aa,bb=ia.tobytes(),ib.tobytes();pixels=[]
        for off in range(0,len(aa),4):
            if aa[off:off+4]!=bb[off:off+4]:pixels.append({'xy':[(off//4)%ia.width,(off//4)//ia.width],'before':list(aa[off:off+4]),'after':list(bb[off:off+4])})
        rows.append({'kind':kind,'file':p.name,'changedPixels':len(pixels),'pixels':pixels})
result={'status':'FAIL' if any(r['changedPixels'] for r in rows) else 'PASS','scope':'Completed light cross-process captures only; interrupted matrix is not complete.','rows':rows}
(BASE/'cross-process-residuals.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':result['status'],'rows':[{k:r[k] for k in ['kind','file','changedPixels']} for r in rows]},ensure_ascii=True))
