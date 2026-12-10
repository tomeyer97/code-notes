// The person on GitHub, asked of VS Code's built-in GitHub sign-in without ever showing a prompt, and a pull request's
// title, state and base read from GitHub's API (a public one without a token). Either may be unknown: what depends on it is then not
// shown (Add this tour to the pull request) or says less (the offer's title line).
import * as vscode from 'vscode'
import type { PrRef } from '../core/prTour'
import type { NameOf } from '../core/tourCredit'
import { readPrInfo, type PrInfo } from './prInfo'
import { log } from '../platform/host'

/** How long the title may take to come. */
const TITLE_WAIT_MS = 4000

/** The scopes asked for when the person signs in from a pull request's page: a private repository's pull request needs
 *  `repo` to be read. */
const SIGN_IN_SCOPES = ['read:user', 'repo']

/** The signed-in GitHub session, silently (no prompt): one that can read private repositories first, else any;
 *  undefined when there is none. */
async function session(): Promise<vscode.AuthenticationSession | undefined> {
  for (const scopes of [SIGN_IN_SCOPES, ['read:user']]) {
    try {
      const s = await vscode.authentication.getSession('github', scopes, { silent: true })
      if (s) return s
    } catch { /* not signed in with these scopes */ }
  }
  return undefined
}

/** VS Code is signed in to GitHub (asked silently). */
export const githubSignedIn = async (): Promise<boolean> => !!(await session()) || (await githubLogins()).length > 0

/** Signs in to GitHub (VS Code's own prompt); true when there is a session now. */
export async function signInToGitHub(): Promise<boolean> {
  try { return !!(await vscode.authentication.getSession('github', SIGN_IN_SCOPES, { createIfNone: true })) } catch { return false }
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

/** How long a login's name may take to come (the tour's line waits for it). */
const NAME_WAIT_MS = 1500
const names = new Map<string, Promise<string | undefined>>()

/** A login's GitHub name (its profile's), on github.com, asked once per login per window; undefined when it has none
 *  or GitHub doesn't say (the login stands for it then: core/tourCredit.ts). */
export function githubName(login: string | undefined, host = 'github.com'): Promise<string | undefined> {
  if (!login || host !== 'github.com') return Promise.resolve(undefined)
  let asked = names.get(login.toLowerCase())
  if (!asked) {
    asked = (async () => {
      const token = (await session())?.accessToken
      try {
        const res = await fetch(`https://api.github.com/users/${encodeURIComponent(login)}`, {
          headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          signal: AbortSignal.timeout(NAME_WAIT_MS),
        })
        const name = res.ok ? ((await res.json()) as { name?: unknown }).name : undefined
        return typeof name === 'string' && name.trim() ? name.trim() : undefined
      } catch {
        return undefined
      }
    })()
    names.set(login.toLowerCase(), asked)
  }
  return asked
}

/** githubName on `host`: the extension's way to ask for a name, as core/tourCredit.ts takes it. */
export const githubNameOn = (host: string): NameOf => (login) => githubName(login, host)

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
