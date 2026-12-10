// GitHub's answer about a pull request, read (no vscode: unit-tested).
import type { PrInfo } from './pageModel'

/** The title, state (merged counts over closed) and base branch of GitHub's pull request JSON. */
export function readPrInfo(v: unknown): PrInfo {
  const p = (v && typeof v === 'object' ? v : {}) as { title?: unknown; state?: unknown; merged_at?: unknown; base?: { ref?: unknown } }
  const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : undefined
  const state = p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : p.state === 'open' ? 'open' : undefined
  const base = typeof p.base?.ref === 'string' ? p.base.ref : undefined
  return { ...(title ? { title } : {}), ...(state ? { state } : {}), ...(base ? { base } : {}) }
}
