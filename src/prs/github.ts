// The person on GitHub, asked of VS Code's built-in GitHub sign-in without ever showing a prompt, and a pull request's
// title, state and base read from GitHub's API (a public one without a token). Either may be unknown: what depends on it is then not
// shown (Add this tour to the pull request) or says less (the offer's title line).
import * as vscode from 'vscode'
import type { PrRef } from '../core/prTour'
import { readPrInfo } from './prInfo'
import type { PrInfo } from './pageModel'
import { log } from '../platform/host'

/** How long the title may take to come. */
const TITLE_WAIT_MS = 4000

/** The signed-in GitHub session, silently (no prompt): undefined when there is none with these scopes. */
async function session(): Promise<vscode.AuthenticationSession | undefined> {
  try { return await vscode.authentication.getSession('github', ['read:user'], { silent: true }) } catch { return undefined }
}

/**
 * The GitHub logins this window is signed in with: the session's, else the accounts VS Code knows (a session with
 * other scopes, made by another extension, is not returned for ours). Never a prompt.
 */
export async function githubLogins(): Promise<string[]> {
  const s = await session()
  if (s) return [s.account.label]
  try { return (await vscode.authentication.getAccounts('github')).map((a) => a.label) } catch { return [] }
}

/** The pull request as GitHub's API says it, on github.com: its title, whether it is open, closed or merged, its base
 *  branch. Undefined elsewhere, offline, or when GitHub doesn't say. */
export async function prInfo(ref: Pick<PrRef, 'host' | 'repo' | 'number'>): Promise<PrInfo | undefined> {
  if (ref.host !== 'github.com') return undefined
  const token = (await session())?.accessToken
  try {
    const res = await fetch(`https://api.github.com/repos/${ref.repo}/pulls/${ref.number}`, {
      headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(TITLE_WAIT_MS),
    })
    if (!res.ok) return undefined
    return readPrInfo(await res.json())
  } catch (e) {
    log().info(`pull request #${ref.number} of ${ref.repo}: not read from GitHub (${e instanceof Error ? e.message : String(e)})`)
    return undefined
  }
}
