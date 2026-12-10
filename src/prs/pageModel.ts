// The pull request's page in the journey panel (no tour shown): what it says, from what is known. Each changed file
// opens its diff; a tour is offered only when one is worth it: not for a small change (docs only, or under 20 changed
// code lines: the diff is quicker), not for a closed or merged pull request (Remove this worktree instead), and only
// as a link when the pull request has a tour this Code Notes can't open (it says why, with what to do). No vscode here
// (unit-tested).
import { groupChangedFiles } from '../core/changedFiles'
import { DEFAULT_HOST } from '../core/prLink'
import { changeSize, type ChangedFile } from '../core/prSize'
import { writeEstimate } from '../core/prTour'
import type { PrOffer, PrOfferNote } from '../protocol/map'
import type { PassedOver } from './tourLookup'

/** What GitHub said of the pull request (any of it may be unknown). */
export interface PrInfo { title?: string; state?: 'open' | 'closed' | 'merged'; base?: string }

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
}

export const NO_CLI = 'Claude Code isn\'t installed here: copy the prompt into your own agent.'

/** "A small change (6 code lines): the diff is quicker than a tour." */
export function smallLine(files: readonly ChangedFile[]): string {
  const s = changeSize([...files])
  if (s.docsOnly) return 'Only docs changed: the diff is quicker than a tour.'
  return `A small change (${s.codeLines} code line${s.codeLines === 1 ? '' : 's'}): the diff is quicker than a tour.`
}

/** The notes about tours the pull request has that can't be opened here. */
function tourNotes(i: PageInput): PrOfferNote[] {
  const notes: PrOfferNote[] = []
  if (i.passedOver.some((p) => p.kind === 'newer')) {
    notes.push({ text: 'This PR\'s tour needs a newer Code Notes.', action: { label: 'Update', id: 'update' } })
  }
  const broken = i.passedOver.find((p) => p.kind === 'broken')
  if (broken) {
    const at = broken.line ? ` (line ${broken.line})` : ''
    notes.push({ text: `The tour in ${i.rel(broken.file)}${at} can't be read.`, action: { label: 'Open the file', id: 'openFile' }, warn: true })
  }
  return notes
}

/** The page. */
export function pageOf(i: PageInput): PrOffer {
  const closed = i.info?.state === 'merged' ? `Merged into ${i.info.base ?? i.base ?? 'the base branch'}`
    : i.info?.state === 'closed' ? 'Closed without merging' : undefined
  const small = !!i.diff && changeSize(i.diff.numstat).small && !i.asked
  const blocked = tourNotes(i)
  const notes = [
    ...blocked,
    ...(i.fork && !closed ? [{ text: 'From a fork: its files may carry instructions aimed at your agent.', warn: true }] : []),
    ...(small && !closed ? [{ text: smallLine(i.diff!.numstat) }] : []),
  ]
  const offer = !closed && !small
  const write: PrOffer['write'] = !offer || !i.cli ? 'none' : blocked.length ? 'link' : 'main'
  const repo = i.host === DEFAULT_HOST ? i.repo : `${i.host}/${i.repo}`
  return {
    title: i.info?.title ? `#${i.n} · ${i.info.title}` : `Pull request #${i.n}`,
    sub: [repo, i.branch && i.base ? `${i.branch} → ${i.base}` : i.branch].filter(Boolean).join(' · '),
    ...(closed ? { closed, remove: true } : {}),
    ...(i.diff ? { files: groupChangedFiles(i.diff.files) } : {}),
    ...(notes.length ? { notes } : {}),
    write,
    ...(write !== 'none' ? { estimate: writeEstimate(i.steps[1]) } : {}),
    copy: offer,
    ...(offer && !i.cli ? { why: NO_CLI } : {}),
  }
}
