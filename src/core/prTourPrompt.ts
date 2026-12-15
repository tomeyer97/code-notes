// What an agent is told to write a pull request's tour. Two modes (PromptMode): a new tour, by the check's tour rules
// (docs/understanding-check.md, "The tour of the change") for a change named by its diff range; or, for a tour behind
// its head, steps added for just the new commits ("Add steps for the new changes": the tour it starts from is named by
// its path). Two prompts: one for any agent (copied; it saves the tour where Code Journeys looks), one for Claude Code
// run by the extension (it writes into a staging folder). No vscode here (unit-tested).
import { skillPreamble } from './agentText'
import { OWN_EXCLUDES } from './ownFiles'
import { shortSha } from './prLink'
import type { PrRef } from './prTour'

/** The change the tour is of. */
export interface PrChange {
  ref: PrRef
  /** The base branch's name, and the commit where the change left it (the diff starts there). */
  base: string
  from: string
  /** How many steps, by the change's size and kind. */
  steps: [number, number]
  kind: 'code' | 'docs' | 'removal'
  /** Add steps for the new changes: the tour (`tour`, an absolute path) was written for `commit`; the new steps are for
   *  `commit`..head only, the tour's own steps kept. */
  since?: { commit: string; tour: string }
}

/** The skill that writes a tour (a journey of the change). */
export const SKILL = 'code-journey'

/** The diff the tour is about, as a command: Code Journeys' own files (src/core/ownFiles.ts: the notes, a shared tour
 *  among them, the understanding check) left out, as the PR comment leaves them out of the pull request's changes. */
export const diffRange = (c: PrChange) =>
  `git diff ${c.since ? `${c.since.commit}..` : `${c.from}...`}${c.ref.head} -- . ${OWN_EXCLUDES.map((p) => `'${p}'`).join(' ')}`

/** A rule as the prompt lists it: one bullet, its sentences on one line. */
const bullet = (...sentences: string[]) => `- ${sentences.join(' ')}`

/** Where a tour's steps go, by the change's kind. */
const FOCUS: Record<PrChange['kind'], string> = {
  docs: 'on the edited text and on the EXISTING code it describes (does the text still say what the code does?)',
  removal: 'on where the code was removed and on code that is still there: where the removed code used to be called (or that nothing calls it), and why removing it is safe',
  code: 'through the changed code AND the unchanged code it depends on (the caller, the table, the retry loop), in the order a request or the data flows',
}

/** The rules both modes end with: Code Journeys' own files stay out, and the skill's check passes. */
const OWN_FILES_RULE = bullet(
  'No step on the files the diff leaves out (Code Journeys\' own: `.code-notes/`, a shared tour among them, and the understanding check): they are not the change.',
)
const checkRule = (lo: number, hi: number) => bullet(
  `\`journey.py check\` passes, except its step count (6-14 is for a journey of the repository; this tour has ${lo}-${hi}).`,
)

/** What a prompt says that depends on what is asked: a new tour of the change, or steps added to a tour behind its
 *  head for just the new commits (`since`). The extension's progress words (writePrTour.ts) come from here too. */
interface PromptMode {
  /** What to write, after the skill is named. */
  task(c: PrChange): string
  /** The change, in one line. */
  changeLine(c: PrChange): string
  /** The tour's rules, one bullet each, for `lo`-`hi` steps. */
  rules(c: PrChange, lo: number, hi: number): string[]
  /** What Claude is doing, for the log ("Claude is writing its tour"). */
  doing: string
  /** The progress notification's title, for pull request `n`. */
  title(n: number): string
}

const prOf = (c: PrChange) => `pull request #${c.ref.number} of ${c.ref.repo}`

const NEW_TOUR: PromptMode = {
  task: (c) => `to write a tour of ${prOf(c)}: a short journey of its change, so a reviewer can click their way through it.`,
  changeLine: (c) => `The change: \`${diffRange(c)}\` in this repository (${shortSha(c.from)} is where it left ${c.base}).`,
  rules: (c, lo, hi) => [
    bullet(`${lo}-${hi} steps ${FOCUS[c.kind]}.`, 'No step that only says something stayed the same.'),
    bullet(
      'Every changed file is in a step, and every changed hunk is on (or inside) a step\'s lines: the tour never skips part of the change.',
      'Group nearby hunks into one step.',
      'Only when the change is too big for that: the last step\'s details end with "Not covered: a.js, b.js", naming each changed file no step shows.',
    ),
    OWN_FILES_RULE,
    bullet('Its title names what the change does, not the area; its question is the one a reviewer would ask.'),
    bullet('Each step title is one fact on the exact lines; 1-3 links per step; no values, no animations.'),
    checkRule(lo, hi),
  ],
  doing: 'writing its tour',
  title: (n) => `Writing the tour of #${n}`,
}

const ADD_STEPS: PromptMode = {
  task: (c) => `to add steps to the tour of ${prOf(c)} for the commits pushed since it was written.`,
  changeLine: (c) => `The new commits: \`${diffRange(c)}\` in this repository (the tour was written for ${shortSha(c.since?.commit ?? '')}).`,
  rules: (c, lo, hi) => [
    bullet(
      `Start from the tour in ${c.since?.tour}: keep its title, question and steps, in their order (their lines may have moved: put each on its lines at the head).`,
    ),
    bullet(
      'Add steps only for what the new commits change, each new hunk on (or inside) a step\'s lines, where the story needs it;',
      'rewrite an old step only where the new commits changed what it says.',
    ),
    bullet(`${lo}-${hi} steps in all.`),
    OWN_FILES_RULE,
    checkRule(lo, hi),
  ],
  doing: 'adding steps for the new changes to its tour',
  title: (n) => `Adding steps to the tour of #${n}`,
}

/** The mode a change asks for: steps added when it says `since`, else a new tour. */
export const promptMode = (c: PrChange): PromptMode => (c.since ? ADD_STEPS : NEW_TOUR)

/** The task, the change and the rules: what both prompts say after where to work. */
function asked(c: PrChange, lead: string): string[] {
  const mode = promptMode(c)
  const [lo, hi] = c.steps
  return [`${lead} ${mode.task(c)}`, mode.changeLine(c), mode.rules(c, lo, hi).join('\n')]
}

/** Where the agent works: the pull request's checkout (a worktree at its head), never another clone's files. */
const workIn = (cwd: string, head: string) => `Work in ${cwd} (the pull request's checkout at ${shortSha(head)}).`

/** The `pr` field the tour file carries, as JSON. */
const prField = (ref: PrRef) => JSON.stringify({ pr: ref }).slice(1, -1)

/** For any agent: write the tour with the code-journey skill at `skill` (an absolute folder: the agent may not have it
 *  installed, so it is named by its path) and save it at `output` (an absolute path). */
export function copyPrompt(c: PrChange & { output: string; skill: string; cwd?: string }): string {
  return [
    ...(c.cwd ? [workIn(c.cwd, c.ref.head)] : []),
    ...asked(c, `Read ${c.skill}/SKILL.md and follow it (the ${SKILL} skill; its script is ${c.skill}/scripts/journey.py)`),
    `Save the journey file as ${c.output}, with one more top-level field:\n${prField(c.ref)}`,
    'Code Journeys opens the tour as soon as that file is there.',
  ].join('\n\n')
}

/** How long writing a tour of `hi` steps takes, about ("about 3 min"; measured: 3 steps ~1 min, 10 steps ~2.5 min). */
export const writeEstimate = (hi: number) => `about ${Math.max(1, Math.ceil(0.5 + hi * 0.2))} min`

/** The slug Claude writes the tour under, in the staging folder. */
export const TOUR_SLUG = 'tour'

/** For Claude Code run by the extension: the skill at `skill`, the tour written into the staging folder `stage`. */
export function writePrompt(c: PrChange & { skill: string; bundled: boolean; stage: string }): string {
  return [
    ...asked(c, skillPreamble(SKILL, c.skill, c.bundled)),
    [
      `Write exactly one journey with the skill's journey.py, slug \`${TOUR_SLUG}\`, always with \`--dir ${c.stage}\``,
      '(a staging folder: Code Journeys keeps the tour once it passes its check).',
      `Run its scripts by their full path (${c.skill}/scripts/…), one command per call: no shell variables, no && or pipes.`,
      'Do not modify any other file.',
    ].join(' '),
    'When done, reply with the step titles, one per line.',
  ].join('\n\n')
}
