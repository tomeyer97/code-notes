// The titles of the pull request's diff tabs, and how a tab of a range of commits is told by its title: a range's tab
// is of one moment and is closed when the window comes back (diffView.ts closeStaleDiffs), and a multi-file diff tab
// says nothing else about itself. Built and recognised here, side by side. No vscode here (unit-tested).
import * as path from 'path'
import { shortSha } from '../../core/prLink'

/** Which range: what the tour leaves out, or the commits since the tour was written. */
export type RangeKind = 'not in the tour' | 'since the tour'

/** A range's tab, all its files: "#7: since the tour (a1b2c3d..e4f5a6b)". */
export const rangeTitle = (pr: number, kind: RangeKind, from: string, to: string) => `#${pr}: ${kind} (${shortSha(from)}..${shortSha(to)})`

/** One file of a range: "refund.js (#7: since the tour (a1b2c3d..e4f5a6b))". */
export const rangeFileTitle = (file: string, range: string) => `${path.basename(file)} (${range})`

/** One file's change the tour leaves out, opened at its line: "refund.js (#7: not in the tour)". */
export const gapTitle = (file: string, pr: number) => `${path.basename(file)} (#${pr}: not in the tour)`

/** A changed file's diff: "refund.js (#7, changes)" (its right side says which head: not a range). */
export const changeTitle = (file: string, pr: number) => `${path.basename(file)} (#${pr}, changes)`

/** The range in any of the titles above but changeTitle's. */
const RANGE = /(?:^|\()#\d+: (?:not in the tour|since the tour)(?: \(|\))/

/** A tab of a range of commits (rangeTitle, rangeFileTitle, gapTitle). */
export const isRangeTitle = (label: string) => RANGE.test(label)
