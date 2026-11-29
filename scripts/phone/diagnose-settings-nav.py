import json
from pathlib import Path
from PIL import Image
import numpy as np
base=Path(__file__).resolve().parents[3]/'DOC/agent--ST桥接重构/task-手机连接/baseline'
a=np.asarray(Image.open(base/'p42-desktop-dark-models-before.png').convert('RGBA')).astype(int)
b=np.asarray(Image.open(base/'p42-desktop-dark-models-after.png').convert('RGBA')).astype(int)
m=np.any(a!=b,axis=2);ys,xs=np.where(m)
r={'changedPixels':int(m.sum()),'bbox':([int(xs.min()),int(ys.min()),int(xs.max()),int(ys.max())] if xs.size else None),'maxDelta':int(np.abs(a-b).max()),'byRow':[[int(y),int(m[y].sum())] for y in np.where(m.any(axis=1))[0]],'outsideSidebar':int(m[:,246:].sum())}
(base/'p42-desktop-first-mismatch.json').write_text(json.dumps(r,indent=2)+'\n',encoding='utf8')
print(json.dumps(r))
