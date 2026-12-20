import { strToU8, zipSync, type Zippable } from 'fflate'
import { htmlToParagraphs } from '../../shared/novels'
import { renderNovelMarkdown } from '../../shared/original-novels'
import type { NovelIndexEntry, OriginalNovelChapter } from '../../shared/types'

export type ExportFormat = 'md' | 'txt' | 'epub'
const xml = (value: string) =>
  value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
const paragraphs = (c: OriginalNovelChapter) =>
  htmlToParagraphs(renderNovelMarkdown(c.markdown))
const heading = (c: OriginalNovelChapter) =>
  [c.volume, c.title].filter(Boolean).join(' · ')
const page = (title: string, body: string) =>
  strToU8(
    '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN"><head><title>' +
      xml(title) +
      '</title></head><body>' +
      body +
      '</body></html>',
  )

/** 从已发布章节构造独立书稿，不打包本机资料、远程图片或外部脚本。 */
export function exportBook(
  book: NovelIndexEntry,
  chapters: OriginalNovelChapter[],
  format: ExportFormat,
): Blob {
  if (!chapters.length) throw new Error('暂时没有可导出的已发布章节')
  if (format !== 'epub') {
    const md = format === 'md'
    const text = [
      (md ? '# ' : '') + book.title,
      book.author,
      ...chapters.map(
        (c) =>
          (md ? '## ' : '') +
          heading(c) +
          '\n\n' +
          (md ? c.markdown : paragraphs(c).join('\n\n')),
      ),
    ]
      .filter(Boolean)
      .join('\n\n')
    return new Blob([text + '\n'], {
      type: md ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    })
  }
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
  }
  let nav = '',
    items = '',
    spine = ''
  chapters.forEach((c, i) => {
    const id = 'c' + (i + 1),
      path = id + '.xhtml',
      title = heading(c)
    nav += '<li><a href="' + path + '">' + xml(title) + '</a></li>'
    items +=
      '<item id="' +
      id +
      '" href="' +
      path +
      '" media-type="application/xhtml+xml"/>'
    spine += '<itemref idref="' + id + '"/>'
    files[path] = page(
      title,
      '<h1>' +
        xml(title) +
        '</h1>' +
        paragraphs(c)
          .map((p) => '<p>' + xml(p) + '</p>')
          .join(''),
    )
  })
  files['nav.xhtml'] = page(
    '目录',
    '<nav epub:type="toc"><h1>目录</h1><ol>' + nav + '</ol></nav>',
  )
  files['book.opf'] = strToU8(
    '<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:' +
      crypto.randomUUID() +
      '</dc:identifier><dc:title>' +
      xml(book.title) +
      '</dc:title><dc:language>zh-CN</dc:language><dc:creator>' +
      xml(book.author || '佚名') +
      '</dc:creator><meta property="dcterms:modified">' +
      new Date().toISOString().slice(0, 19) +
      'Z</meta></metadata><manifest><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/>' +
      items +
      '</manifest><spine>' +
      spine +
      '</spine></package>',
  )
  return new Blob([new Uint8Array(zipSync(files))], {
    type: 'application/epub+zip',
  })
}
