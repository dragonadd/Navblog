import assert from 'node:assert/strict'
import { test } from 'node:test'
import iconv from 'iconv-lite'
import { decodeTxtBuffer, inspectMobiBinary, parseNovelBuffer, parseTxtBuffer } from './novels'

function makeDualFormatMobi() {
  const buffer = Buffer.alloc(150)
  buffer.writeUInt16BE(3, 76)
  const recordStarts = [102, 122, 130]
  recordStarts.forEach((offset, index) => {
    buffer.writeUInt32BE(offset, 78 + index * 8)
  })
  buffer.write('MOBI', 118, 'ascii')
  buffer.write('BOUNDARY', 122, 'ascii')
  buffer.write('MOBI', 146, 'ascii')
  return buffer
}

test('TXT detects UTF-8, GBK, GB18030 and UTF-16LE and splits chapters', () => {
  const text = '第一章 初遇\n正文一\n第二章 转折\n正文二'
  const cases = [Buffer.from(text, 'utf8'), iconv.encode(text, 'gbk'), iconv.encode(text, 'gb18030'), Buffer.concat([Buffer.from([0xff, 0xfe]), iconv.encode(text, 'utf16-le')])]
  for (const input of cases) {
    const decoded = decodeTxtBuffer(input)
    assert.ok(decoded.text.includes('第一章'))
    const parsed = parseTxtBuffer(input, '书名 - 作者.txt')
    assert.equal(parsed.title, '书名')
    assert.equal(parsed.author, '作者')
    assert.equal(parsed.chapters.length, 2)
    assert.equal(parsed.chapters[0].title, '第一章 初遇')
  }
})

test('AZW3 is rejected and MOBI checks select the matching parser', async () => {
  await assert.rejects(parseNovelBuffer(Buffer.from('invalid'), 'unsupported.azw3'), /仅支持 TXT \/ EPUB \/ MOBI/)
  const encrypted = Buffer.alloc(120)
  encrypted.writeUInt16BE(1, 76)
  encrypted.writeUInt32BE(86, 78)
  encrypted.write('MOBI', 102, 'ascii')
  assert.equal(inspectMobiBinary(encrypted, 'book.mobi'), 'mobi')
  encrypted.writeUInt16BE(2, 98)
  assert.throws(() => inspectMobiBinary(encrypted, 'encrypted.mobi'), /DRM.*EPUB/)
  assert.throws(() => inspectMobiBinary(Buffer.concat([Buffer.from('CONT\x00\x00\x00\x00'), Buffer.alloc(100)]), 'book.mobi'), /KFX.*EPUB/)

  const dualFormat = makeDualFormatMobi()
  assert.equal(inspectMobiBinary(dualFormat, 'dual-format.mobi'), 'kf8')
  dualFormat.writeUInt16BE(2, 142)
  assert.throws(() => inspectMobiBinary(dualFormat, 'encrypted-kf8.mobi'), /DRM.*EPUB/)
})
