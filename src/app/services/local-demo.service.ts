import { Injectable, signal } from '@angular/core'
import type { NovelChunk, NovelToc } from '../../shared/types'

export function isLocalPreview(hostname: string): boolean {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
    hostname.toLowerCase(),
  )
}

/** 本地后台演示：浏览器中的文件副本，与 Token 和远程仓库分离。 */
@Injectable({ providedIn: 'root' })
export class LocalDemoService {
  readonly available = isLocalPreview(location.hostname)
  private key = `navblog:local-demo:v1:${new URL(document.baseURI).pathname}`
  readonly active = signal(this.available && this.readSession())
  readonly version = signal(0)
  private files: Record<string, string | null> = this.loadFiles()
  private novelPreviews = new Map<
    string,
    { toc: NovelToc; chunks: Map<string, NovelChunk> }
  >()

  enter() {
    if (!this.available)
      throw new Error('本地演示仅可在 localhost 或回环地址使用')
    try {
      sessionStorage.setItem(this.key, 'active')
    } catch {}
    this.active.set(true)
    this.version.update((v) => v + 1)
  }

  exit() {
    try {
      sessionStorage.removeItem(this.key)
    } catch {}
    this.active.set(false)
    this.version.update((v) => v + 1)
  }

  exportFiles(): string {
    if (!this.available || !this.active()) throw new Error('请先进入本地演示')
    return JSON.stringify(this.files, null, 2)
  }

  listPrefix(prefix: string): Record<string, string | null> {
    if (!this.active()) return {}
    const out: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(this.files)) {
      if (k.startsWith(prefix)) out[k] = v
    }
    return out
  }

  setNovelPreview(slug: string, toc: NovelToc, chunks: NovelChunk[]) {
    const map = new Map<string, NovelChunk>()
    for (const chunk of chunks) {
      map.set(`chunk-${String(chunk.chunkIndex).padStart(3, '0')}.json`, chunk)
    }
    this.novelPreviews.set(slug, { toc, chunks: map })
  }

  getNovelToc(slug: string): NovelToc | undefined {
    if (!this.active()) return undefined
    return this.novelPreviews.get(slug)?.toc
  }

  getNovelChunk(slug: string, chunkFile: string): NovelChunk | undefined {
    if (!this.active()) return undefined
    return this.novelPreviews.get(slug)?.chunks.get(chunkFile)
  }

  deleteNovelPreview(slug: string) {
    this.novelPreviews.delete(slug)
  }

  read(path: string): string | null | undefined {
    if (!this.active() || !Object.hasOwn(this.files, path)) return undefined
    return this.files[path]
  }

  readJson<T>(path: string, fallback: T): T {
    const value = this.read(path)
    if (value == null) return fallback
    try {
      const parsed = JSON.parse(value)
      if (
        Array.isArray(fallback)
          ? Array.isArray(parsed)
          : parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      )
        return parsed as T
    } catch {}
    return fallback
  }

  save(
    changes: {
      path: string
      content: string | null
      base64?: boolean
      expectedContent?: string | null
    }[],
  ) {
    if (!this.available || !this.active()) throw new Error('请先进入本地演示')
    const files = this.loadFiles()
    for (const change of changes) {
      if (change.expectedContent !== undefined) {
        const current = Object.hasOwn(files, change.path)
          ? files[change.path]
          : Object.hasOwn(this.files, change.path)
            ? null
            : change.expectedContent
        if (current !== change.expectedContent)
          throw new Error(
            '文件已被其他窗口修改，请重新读取后重试；当前输入已保留',
          )
      }
    }
    for (const change of changes) {
      // 大体积二进制小说原文件在本地演示中不撑爆 localStorage，仅记录占位标记
      if (
        change.content !== null &&
        change.base64 &&
        change.path.startsWith('data/novels/')
      ) {
        files[change.path] = `__LOCAL_DEMO_BINARY__:${change.content.length}`
      } else {
        files[change.path] = change.content
      }
    }
    try {
      localStorage.setItem(this.key, JSON.stringify(files))
    } catch {
      throw new Error('无法保存本地演示数据，请检查浏览器存储权限或空间')
    }
    this.files = files
    this.version.update((v) => v + 1)
  }

  private readSession(): boolean {
    try {
      return sessionStorage.getItem(this.key) === 'active'
    } catch {
      return false
    }
  }

  private loadFiles(): Record<string, string | null> {
    if (!this.available) return {}
    try {
      const files: unknown = JSON.parse(localStorage.getItem(this.key) || '{}')
      if (files && typeof files === 'object' && !Array.isArray(files)) {
        return Object.fromEntries(
          Object.entries(files).filter(
            ([, value]) => value === null || typeof value === 'string',
          ),
        )
      }
    } catch {}
    return {}
  }
}
