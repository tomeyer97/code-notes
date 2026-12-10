// "Add this tour to the pull request" in a pull request's window (docs/pr-tours.md, "Share it"): offered to the author
// only (the head branch in this repository, the signed-in GitHub account the link's author, else their git identity a
// committer of it), confirmed in one modal (what the commit does; a tour behind its head says so, with Refresh First),
// committed with who shared it and pushed (shareTour.ts); its words are shareTexts.ts'. The tour's line
// (tourController.ts) shows the offer and while it is added.
import * as vscode from 'vscode'
import { definedOnly } from '../../core/objects'
import { shortSha } from '../../core/prLink'
import { canShareTour, type PrRef } from '../../core/prTour'
import type { LoadedJourney } from '../../journeys/steps'
import type { PrTourInfo } from '../../protocol/map'
import { gitOut } from '../../platform/git'
import { log } from '../../platform/host'
import { fireAndForget, showError } from '../../platform/run'
import { githubLogins, githubName } from '../github'
import { readPersonalTour } from '../tour/personalTour'
import type { PrContext } from '../tour/prContext'
import { SHARE_YES, shareFailureText, sharedText, shareQuestion } from './shareTexts'
import { shareTour, type SharePlan } from './shareTour'
import { branchIsHere, committedHere, headOf, type PrDiff } from '../tour/tourGit'

type Bar = NonNullable<PrTourInfo['prTour']>

/** The head branch is in this repository (no fork) and the person is its author: the signed-in GitHub account is the
 *  link's author; not signed in, their git identity wrote a commit of it (the push decides the rest). */
export async function mayShare(ctx: PrContext, pr: PrRef, diff: PrDiff | undefined): Promise<boolean> {
  const { author, branch, fork, head: linked } = ctx.intent
  if (!branch || fork) return false
  const head = await headOf(ctx.worktree)
  const remote = await ctx.remote()
  const heads = [pr.head, linked, head].filter((h): h is string => !!h)
  const sameRepo = !!remote && (await branchIsHere(ctx.worktree, remote, branch, heads))
  const login = await githubLogin(author)
  const committed = !login && !!diff && (await committedHere(ctx.worktree, diff.from))
  return canShareTour(definedOnly({ login, author: author || undefined, sameRepo, committedHere: committed }))
}

/** What the flow needs of the tour's line: the line as it is, the offer's state set, the tour brought up to date
 *  first (Add Steps First / Refresh First), and which tour on the branch it replaces ("Bob Martins's tour"). */
export interface ShareDeps { ctx: PrContext; bar: Bar; setShare(s: Bar['share']): void; refresh(): Promise<void>; replaces?: string }

/** What adding the tour needs: its pull request, the head branch, the remote and the tour file's JSON; undefined when
 *  one of them is missing. */
async function shareInputs(ctx: PrContext, lj: LoadedJourney): Promise<{ ref: PrRef; branch: string; remote: string; tour: Record<string, unknown> } | undefined> {
  const ref = lj.pr?.ref, branch = ctx.intent.branch
  const remote = await ctx.remote()
  const tour = await readPersonalTour(lj.uri.fsPath)
  if (!ref || !branch || !remote || !tour) return undefined
  return { ref, branch, remote, tour }
}

/** Add this tour to the pull request: confirmed, committed on its branch with who shared it, and pushed. */
export async function shareFlow(lj: LoadedJourney, d: ShareDeps): Promise<void> {
  const { ctx } = d
  const inputs = await shareInputs(ctx, lj)
  if (!inputs || d.bar.share !== 'offer') return
  const { branch } = inputs
  d.setShare('sharing')
  let refreshFirst = false
  const confirm = async (p: SharePlan) => {
    const a = await confirmShare(d, p)
    refreshFirst = a === 'refresh'
    return a === 'yes'
  }
  const r = await shareTour({ ...inputs, wt: ctx.worktree, now: new Date(), sharedBy: await sharer(ctx), confirm })
  d.setShare(r.ok ? undefined : 'offer')
  if (r.ok) {
    ctx.say(`tour added: ${r.file} in ${shortSha(r.commit)} (${r.where}), pushed to ${branch}`)
    fireAndForget(vscode.window.showInformationMessage(sharedText(ctx.prNumber, branch, r.where)), 'pull request: shared')
  } else if (r.step !== 'cancelled') {
    log().error(`pull request #${ctx.prNumber}: adding the tour failed at ${r.step}: ${r.detail}`)
    fireAndForget(showError(shareFailureText(r, branch)), 'pull request: share failed')
  } else if (refreshFirst) await d.refresh()
}

/** Who shares the tour, for its credit (core/prTour.ts tourCredit): the GitHub account VS Code is signed in with (the
 *  pull request's author's first), by its GitHub name when it has one, else its login; not signed in, the git name. */
async function sharer(ctx: PrContext): Promise<string | undefined> {
  const login = await githubLogin(ctx.intent.author)
  if (login) return (await githubName(login, ctx.intent.host)) ?? login
  return gitOut(ctx.worktree, ['config', 'user.name'])
}

/** The person on GitHub: the login VS Code is signed in with, the pull request's `author` first when it is one. */
async function githubLogin(author: string | undefined): Promise<string | undefined> {
  const logins = await githubLogins()
  return logins.find((l) => l.toLowerCase() === author?.toLowerCase()) ?? logins[0]
}

/** One modal: what adding the tour does to the branch; a tour behind its head says so first (Refresh First). */
async function confirmShare(d: ShareDeps, p: SharePlan): Promise<'yes' | 'refresh' | undefined> {
  const behind = d.bar.behind ? { text: d.bar.behind, missesNew: !!d.bar.notCovered, addSteps: !!d.bar.addSteps } : undefined
  const q = shareQuestion(d.ctx.prNumber, p, behind, d.replaces)
  const a = await vscode.window.showInformationMessage(q.message, { modal: true, detail: q.detail }, SHARE_YES, ...(q.first ? [q.first] : []))
  return a === SHARE_YES ? 'yes' : a && a === q.first ? 'refresh' : undefined
}
