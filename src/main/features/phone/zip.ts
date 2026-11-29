import { deflateRawSync } from 'node:zlib'
import { uniqueFileName } from '../transfer/names'

const table = Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** ZIP32, per-entry raw deflate, UTF-8 names (bit 11); no temporary files. */
export function buildExportZip(files: readonly { name: string; text: string }[]): Buffer {
  if (files.length > 65535) throw new Error('导出会话数量超过 ZIP 上限')
  const local: Buffer[] = [], central: Buffer[] = [], names = new Set<string>()
  let offset = 0, centralSize = 0
  for (const file of files) {
    const extension = file.name.endsWith('.nc.json') ? '.nc.json' : '.jsonl'
    const name = uniqueFileName(file.name.slice(0, -extension.length), extension, names)
    names.add(name)
    const encoded = Buffer.from(name, 'utf8'), bytes = Buffer.from(file.text, 'utf8')
    const compressed = deflateRawSync(bytes), crc = crc32(bytes)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x0800, 6); header.writeUInt16LE(8, 8)
    header.writeUInt16LE(0x21, 12) // 1980-01-01, deterministic archive metadata
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(compressed.length, 18)
    header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(encoded.length, 26)
    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x0800, 8); directory.writeUInt16LE(8, 10); directory.writeUInt16LE(0x21, 14)
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(compressed.length, 20)
    directory.writeUInt32LE(bytes.length, 24); directory.writeUInt16LE(encoded.length, 28)
    directory.writeUInt32LE(offset, 42)
    local.push(header, encoded, compressed); central.push(directory, encoded)
    offset += header.length + encoded.length + compressed.length
    centralSize += directory.length + encoded.length
    if (offset + centralSize > 0xffffffff) throw new Error('导出大小超过 ZIP32 上限')
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}
