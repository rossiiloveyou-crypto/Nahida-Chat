from pathlib import Path
from PIL import Image
from collections import Counter
import json
BASE=Path(__file__).resolve().parents[3]/'DOC/agent--ST桥接重构/task-手机连接/baseline'
a=Image.open(BASE/'p4-desktop-before/ui-map-v1-chat-conversation.png').convert('RGBA')
b=Image.open(BASE/'p4-desktop-after/ui-map-v1-chat-conversation.png').convert('RGBA')
counts=Counter(x%52 for y in range(a.height) for x in range(a.width) if a.getpixel((x,y))!=b.getpixel((x,y)))
n=sum(counts.values());four=sum(counts[x] for x in [31,32,33,34])
r={'changedPixels':n,'periodPhysicalPixels':52,'dominantFourResidues':[31,32,33,34],'pixelsInDominantFourResidues':four,'fraction':four/n,'residueCounts':dict(sorted(counts.items())),'interpretation':'52 physical pixels equals five 8 CSS-pixel grid periods at DPR 1.3; concentration identifies fine-grid rasterization, not displaced content. This diagnostic does not mask pixels or change FAIL.'}
(BASE/'p4-desktop-forensics/original-grid-period.json').write_text(json.dumps(r,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(r,ensure_ascii=True))
