from PIL import Image
import numpy as np,json,pathlib
base=pathlib.Path('../DOC/agent--ST桥接重构/task-手机连接/baseline/p45-features-2026-12-01T16-17-27-448Z')
rows=[]
for route in ['prompts','memory','qq','about']:
 a=np.array(Image.open(base/('before-light-'+route+'.png')).convert('RGBA'));b=np.array(Image.open(base/('after-light-'+route+'.png')).convert('RGBA'));m=np.any(a!=b,axis=2);y,x=np.where(m);outside=m.copy();outside[:,:246]=False
 rows.append(dict(route=route,changedPixels=int(m.sum()),outsideSidebarChangedPixels=int(outside.sum()),bbox=[int(x.min()),int(y.min()),int(x.max()+1),int(y.max()+1)] if len(x) else None))
(base/'a09-pixel-localization.json').write_text(json.dumps(rows,indent=2),encoding='utf8');print(json.dumps(rows,indent=2))
