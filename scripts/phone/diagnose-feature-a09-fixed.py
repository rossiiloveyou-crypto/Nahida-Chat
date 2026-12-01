from PIL import Image
import numpy as np,json,pathlib
base=pathlib.Path('../DOC/agent--ST桥接重构/task-手机连接/baseline/p45-a09-fixed-2026-12-01T16-29-19-572Z')
a=json.loads((base/'before-receipt.json').read_text(encoding='utf8'));b=json.loads((base/'after-receipt.json').read_text(encoding='utf8'));rows=[]
for left in a['desktop']:
 right=next((r for r in b['desktop'] if r['id']==left['id'] and r['theme']==left['theme']),None)
 if not right: rows.append(dict(route=left['id'],theme=left['theme'],status='N/A'));continue
 x=np.array(Image.open(left['file']).convert('RGBA'));y=np.array(Image.open(right['file']).convert('RGBA'));m=np.any(x!=y,axis=2);changed=int(m.sum());body=int(m[:,246:].sum());geom=left['geometry']==right['geometry'];stable=left['stable'] and right['stable'];ok=stable and geom and (changed==0 if left['id']=='chat' else body==0)
 rows.append(dict(route=left['id'],theme=left['theme'],changedPixels=changed,outsideSidebarChangedPixels=body,geometryEqual=geom,AA=left['stable'],BB=right['stable'],status='PASS' if ok else 'FAIL',before=left['file'],after=right['file']))
report=dict(status='PASS' if len(rows)==26 and all(r['status']=='PASS' for r in rows) else 'FAIL',scope='Production renderer/preload, same reset userData path, identical replayed QQ display reads; no pixel masking; sidebar boundary x246',rows=rows)
(base/'comparison.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(report,indent=2))
