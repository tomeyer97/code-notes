// The pull request's page in the journey panel (no tour shown): what it says, from what is known. Each changed file
// opens its diff; a tour is offered only when one is worth it: not for a small change (docs only, or under 20 changed
// code lines: the diff is quicker), not for a closed or merged pull request (Remove this worktree instead), and only
// as a link when the pull request has a tour this Code Journeys can't open (it says why, with what to do). No vscode here
// (unit-tested).
import { groupChangedFiles } from '../../core/changedFiles'
import { definedOnly } from '../../core/objects'
import { repoLabel } from '../../core/prLink'
import { changeSize, type ChangedFile } from '../../core/prSize'
import { NEEDS_NEWER } from '../../core/prTour'
import { writeEstimate } from '../../core/prTourPrompt'
import { plural } from '../../core/text'
import type { PrOffer, PrOfferNote } from '../../protocol/map'
import type { PrInfo } from '../prInfo'
import { prRowLabel } from '../prVocab'
import type { PassedOver } from '../tour/tourLookup'

export interface PageInput {
  n: number
  repo: string
  host: string
  branch?: string
  /** The base branch's name (the link's, or the one the diff was taken against). */
  base?: string
  info?: PrInfo
  /** The change (undefined: git couldn't read it). */
  diff?: { files: string[]; numstat: ChangedFile[] }
  /** The tour's step range for this change. */
  steps: [number, number]
  /** Claude Code can write the tour here. */
  cli: boolean
  fork: boolean
  /** Tour files that are there but can't be opened; `rel` makes a path relative to the worktree. */
  passedOver: readonly PassedOver[]
  rel(file: string): string
  /** "Write my own": the offer even when the change is small (the person asked for it). */
  asked?: boolean
  /** The way back to the tour that was shown ("‹ Author's tour (4 steps)"). */
  back?: string
  /** GitHub didn't say (no title) and VS Code isn't signed in to GitHub: one line offers to sign in. */
  signIn?: boolean
  /** The worktree's dependencies aren't installed: errors about missing packages are not the pull request's. */
  noDeps?: boolean
  /** The person has a tour of their own: Write rewrites it. */
  own?: boolean
}

export const NO_DEPS = 'Dependencies aren\'t installed in this worktree: errors about missing packages aren\'t the PR\'s.'

/** Why a fork's pull request is a risk for the agent that writes its tour: the page's note and the write confirm. */
const FORK_RISK = 'its files may carry instructions aimed at your agent'
export const FORK_NOTE = `From a fork: ${FORK_RISK}.`
export const FORK_DETAIL = `${FORK_RISK[0].toUpperCase()}${FORK_RISK.slice(1)}, which runs with your access. Read the change first.`

export const NO_CLI = 'Claude Code isn\'t installed here: copy the prompt into your own agent.'

/** "A small change (6 code lines): the diff is quicker than a tour." */
export function smallLine(files: readonly ChangedFile[]): string {
  const s = changeSize([...files])
  if (s.docsOnly) return 'Only docs changed: the diff is quicker than a tour.'
  return `A small change (${plural(s.codeLines, 'code line')}): the diff is quicker than a tour.`
}

/** The notes about tours the pull request has that can't be opened here. */
function tourNotes(i: PageInput): PrOfferNote[] {
  const notes: PrOfferNote[] = []
  if (i.passedOver.some((p) => p.kind === 'newer')) {
    notes.push({ text: `This PR's tour ${NEEDS_NEWER}.`, action: { label: 'Update', id: 'update' } })
  }
  const broken = i.passedOver.find((p) => p.kind === 'broken')
  if (broken) {
    const at = broken.line ? ` (line ${broken.line})` : ''
    // Your own tour is named as yours: its file is in the extension's storage, a path that means nothing here.
    const which = broken.source === 'personal' ? 'Your tour' : `The tour in ${i.rel(broken.file)}`
    notes.push({ text: `${which}${at} can't be read.`, action: { label: 'Open the file', id: 'openFile' }, warn: true })
  }
  return notes
}

/** "Merged into main", "Closed without merging"; undefined while it is open (or GitHub didn't say). */
function closedLine(i: PageInput): string | undefined {
  if (i.info?.state === 'merged') return `Merged into ${i.info.base ?? i.base ?? 'the base branch'}`
  if (i.info?.state === 'closed') return 'Closed without merging'
  return undefined
}

/** How the page offers to write a tour: as its main button, as a link (a tour it can't open is there), or not. */
function writeOffer(offered: boolean, cli: boolean, blocked: boolean): PrOffer['write'] {
  if (!offered || !cli) return 'none'
  return blocked ? 'link' : 'main'
}

/** The page. */
export function pageOf(i: PageInput): PrOffer {
  const closed = closedLine(i)
  const small = !!i.diff && changeSize(i.diff.numstat).small && !i.asked
  const blocked = tourNotes(i)
  const notes: PrOfferNote[] = [...blocked]
  if (i.signIn && !i.info?.title) notes.push({ text: 'Sign in to GitHub to see the title.', action: { label: 'Sign in', id: 'signin' } })
  if (i.fork && !closed) notes.push({ text: FORK_NOTE, warn: true })
  if (small && !closed) notes.push({ text: smallLine(i.diff!.numstat) })
  if (i.noDeps && !closed) notes.push({ text: NO_DEPS })
  const offer = !closed && !small
  const write = writeOffer(offer, i.cli, blocked.length > 0)
  const repo = repoLabel(i)
  return definedOnly({
    back: i.back,
    // The title only (not the branch, said on the line below): without one, "Pull request #7".
    title: i.info?.title ? prRowLabel(i.n, i.info.title) : `Pull request #${i.n}`,
    sub: [repo, i.branch && i.base ? `${i.branch} → ${i.base}` : i.branch].filter(Boolean).join(' · '),
    closed,
    remove: closed ? true : undefined,
    files: i.diff ? groupChangedFiles(i.diff.files) : undefined,
    notes: notes.length ? notes : undefined,
    write,
    estimate: write !== 'none' ? writeEstimate(i.steps[1]) : undefined,
    rewrite: write !== 'none' && i.own ? true : undefined,
    copy: offer,
    why: offer && !i.cli ? NO_CLI : undefined,
  })
}
