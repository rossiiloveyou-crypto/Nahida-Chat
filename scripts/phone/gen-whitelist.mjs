#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const source = '../DOC/agent--ST桥接重构/task-手机连接/baseline/p0-channels-matrix.json'
const matrix = JSON.parse(fs.readFileSync(path.resolve(root, source), 'utf8'))
if (matrix.violations.length) throw new Error('Matrix has unresolved violations')
const rows = matrix.channels.filter(row => row.direction === 'invoke')
const tables = { allowed: '是', pending: '暂缓', special: '专案', denied: '否' }
const lines = ['// AUTO-GENERATED · 不要手改', '// Source: ' + source, '']
for (const [name, exposure] of Object.entries(tables)) {
 const selected = rows.filter(row => row.exposure === exposure)
 lines.push('export const ' + name + ' = new Map<string, string>(' + JSON.stringify(selected.map(row => [row.channel, [row.keyword, row.reason].filter(Boolean).join(': ')]), null, 2) + ')', '')
}
lines.push('export const secretChannels = new Set<string>(' + JSON.stringify(rows.filter(row => row.secretFields.length).map(row => row.channel), null, 2) + ')', '')
const content = lines.join('\n')
const out = path.join(root, 'src/main/features/phone/whitelist.generated.ts')
if (process.argv.includes('--check')) {
 if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== content) throw new Error('Generated whitelist drift')
} else fs.writeFileSync(out, content)
console.log(JSON.stringify({ status: 'PASS', check: process.argv.includes('--check'), allowed: rows.filter(row => row.exposure === '是').map(row => row.channel) }))
