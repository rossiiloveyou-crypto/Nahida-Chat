from pathlib import Path
from urllib.parse import urlparse,parse_qs
import json
BASE=Path(__file__).resolve().parents[3]/'DOC/agent--ST桥接重构/task-手机连接/baseline/p4-desktop-forensics'
rows=[]
for theme in ['light','dark']:
    p=BASE/('same-window-'+theme)/'current-2/forensic-captures.json'
    if not p.exists():continue
    metadata=json.loads(p.read_text(encoding='utf8'));states={}
    for c in metadata['captures']:
        variant=Path(c['variant']).name;v=int(parse_qs(urlparse(c['state']['url']).query)['v'][0]);view=v//4
        states[(variant,view)]=c
    for kind,left,right in [('AA','anchor-1','anchor-2'),('AB','anchor-1','current-1'),('BB','current-1','current-2'),('AB-repeat','anchor-2','current-2')]:
        for view in range(4):
            a=states.get((left,view));b=states.get((right,view))
            if not a or not b:rows.append({'theme':theme,'kind':kind,'view':view,'status':'MISSING'});continue
            rows.append({'theme':theme,'kind':kind,'view':view,'status':'PASS' if a['state']['targets']==b['state']['targets'] else 'FAIL','sameRendererProcess':a['processId']==b['processId'],'processIds':[a['processId'],b['processId']],'targetCounts':[len(a['state']['targets']),len(b['state']['targets'])]})
result={'status':'PASS' if len(rows)==32 and all(r['status']=='PASS' for r in rows) else 'FAIL','comparison':'Unrounded getBoundingClientRect().toJSON() for every labeled target; no tolerance','rows':rows}
(BASE/'fractional-geometry-analysis.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(result,ensure_ascii=True))
