import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {root,base,hash} from './verify-phase4.mjs'
const original=path.join(base,'p0-channels-matrix.json.review-1795944032935')
const before=JSON.parse(fs.readFileSync(original)),after=JSON.parse(fs.readFileSync(path.join(base,'p0-channels-matrix.json')))
const diffs=[]
function diff(a,b,p=''){if(JSON.stringify(a)===JSON.stringify(b))return;if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){for(const k of new Set([...Object.keys(a),...Object.keys(b)]))diff(a[k],b[k],p+'/'+k)}else if(Array.isArray(a)&&Array.isArray(b)&&a.length===b.length){a.forEach((v,i)=>diff(v,b[i],p+'/'+i))}else diffs.push({path:p,before:a??null,after:b??null})}
diff(before,after)
const fields=after.channels.flatMap(r=>r.returnFields.filter(f=>f.path==='appearance.storiesRatio').map(f=>({channel:r.channel,...f})))
const expected=diffs.filter(d=>/^\/sourceHashes\//.test(d.path)||/\/returnFields(?:\/|$)/.test(d.path))
const unexpected=diffs.filter(d=>!expected.includes(d))
const projected=row=>({...row,returnFields:row.returnFields.filter(f=>f.path!=='appearance.storiesRatio').map(f=>{const copy={...f};delete copy.line;return copy})})
assert.deepEqual(before.channels.map(projected),after.channels.map(projected),'non-return-field channel contract changed')
const baselineSources=JSON.parse(fs.readFileSync(path.join(base,'p43-before.json'))).sourceHashes
const provenance=Object.entries(before.sourceHashes).every(([f,h])=>baselineSources[f]===h)
const result={status:!unexpected.length&&fields.length===2&&provenance?'PASS':'FAIL',original:path.basename(original),originalSha256:hash(original),originalSourceBoundToPrechange:provenance,differences:diffs,unexpected,addedReturnFields:fields,explanation:'Existing settings:get/save responses add optional appearance.storiesRatio; shifted source line references are regenerated. No channels, whitelist, credentials, event semantics or API methods changed.'}
fs.writeFileSync(path.join(base,'p43-audit-reconciliation.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({status:result.status,differences:diffs.length,unexpected,fields,provenance}));if(result.status!=='PASS')process.exitCode=1
