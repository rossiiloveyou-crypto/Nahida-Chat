import fs from 'node:fs'
import path from 'node:path'
import {root,base,hash} from './verify-phase4.mjs'
const evidence=JSON.parse(fs.readFileSync(path.join(base,'p42-navigation.json'),'utf8'))
let md='# 手机设置分区导航定位图（P4.2）\n\n'
md+='由 scripts/phone/write-settings-nav-map.mjs 从生产 HTTP/shim 探针坐标生成；截图由既有 GridOverlay 绘制。实际视口以图片尺寸和每节标注为准。\n\n'
md+='阶段尚未验收：桌面深色严格截图门禁失败，完整构建被现有 host 文件占用。功能证据与阶段出口分开记录。\n\n'
md+='此前 docs/ui/phone-settings 与 phone-settings-390 中的图片实际视口为888/882px，均为无效手机夹具，保留用于排查；不引用其 P4.9 为手机通过证据。\n\n'
for(const shot of evidence.screenshots){
 if(hash(path.join(base,shot.file))!==shot.sha256||hash(path.join(base,shot.cleanFile))!==shot.cleanSha256)throw Error('Screenshot hash mismatch')
 const rel=path.relative(path.join(root,'docs/ui'),path.join(base,shot.file)).replaceAll('\\','/'),clean=path.relative(path.join(root,'docs/ui'),path.join(base,shot.cleanFile)).replaceAll('\\','/')
 md+='## '+shot.file+'\n\n'
 md+='[网格图]('+encodeURI(rel)+') · [干净图]('+encodeURI(clean)+')\n\n'
 md+='实际视口：'+(shot.file.includes('320')?'320':'390')+'×844；'+shot.gate+'。\n\n'
 md+='网格 SHA-256：'+shot.sha256+'\n\n干净 SHA-256：'+shot.cleanSha256+'\n\n'
 md+='| 标签 | x | y | 宽 | 高 |\n|---|---:|---:|---:|---:|\n'
 for(const item of shot.locators){const r=item.rect;md+='| '+item.label.replaceAll('|','／')+' | '+[r.x,r.y,r.width,r.height].map(v=>Math.round(v*100)/100).join(' | ')+' |\n'}
 md+='\n坐标来自实际 DOM；横向滚动条内的离屏条目只列与视口相交者，完整清单及每项44px断言见 p42-navigation.json。页面级无横向溢出；模型表单内部的既有宽内容留待 P4.5。\n\n'
}
const out=path.join(root,'docs/ui/PHONE_SETTINGS_MAP.md');fs.writeFileSync(out,md);console.log(JSON.stringify({out,views:evidence.screenshots.length,sourceStatus:evidence.status}))
