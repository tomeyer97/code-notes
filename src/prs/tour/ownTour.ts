// Whose a pull request's tour is: the person's own (kept in the extension's storage, tourLookup.ts place c), or the
// author's (the check file's, the shared one, or the person's copy of it). One rule for it, and the word the
// worktree's record keeps for the tour shown last (prRecords.ts), both ways. No vscode here (unit-tested).
import type { TourSource } from './tourLookup'

/** The person's own tour (not the author's, nor the person's copy of the author's). */
export const isOwn = (t: { source: TourSource }): boolean => t.source === 'personal'

/** One of `all` is the person's own. */
export const hasOwn = (all: readonly { source: TourSource }[]): boolean => all.some(isOwn)

/** Which tour a worktree's record says was shown last: the person's, or the author's. */
export type RecordedTour = 'personal' | 'author'

/** The record's word for the tour `t`. */
export const recordedTour = (t: { source: TourSource }): RecordedTour => (isOwn(t) ? 'personal' : 'author')

/** `t` is the tour the record's word `was` names. */
export const isRecorded = (t: { source: TourSource }, was: RecordedTour): boolean => recordedTour(t) === was
