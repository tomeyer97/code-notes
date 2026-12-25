// Runs inside a real VS Code opened as a pull request link opens it (run.ts, the prWindow suite: the folder is the
// pull request's worktree and the profile holds the link's intent): its shared tour opens, and podcasts play there, a
// journey's and the tour's own.
import * as vscode from 'vscode'
import * as path from 'path'
import assert from 'assert'
import { Chapter, createSuiteContext, runChapters, test, windowShot } from './helpers'
import { ui } from './devtools'
import { PR, PR_BRANCH } from './fixtures'
import { ctx, setMainContext, tour } from './main/context'
import { sharedTourOf, SHARED_TOURS_DIR } from '../../src/core/ownFiles'
import { at, pause, seekTo } from './main/podcast/player'
import { LOAD_MS, MOVE_MS, pod, podUntil, QUICK_MS } from './main/podcast/state'
import { audioMoves, frameOf } from './main/podcast/webview'

/** The id the pull request's tour is walked under. */
const tourId = () => pod().journeys.find((id: string) => id !== 'greeting') as string

/** A click on ▶ Listen to Journey of the sidebar row with `text`, as a person does it: the mouse on the row, its button. */
async function listenOnRow(text: string | RegExp): Promise<void> {
  const row = (await ui()).locator('.monaco-list-row', { hasText: text }).first()
  await row.hover()
  await row.locator('.action-label[aria-label^="Listen to Journey"]').click()
}

/** `id` plays: a click in the sidebar unlocks no webview's audio, so the first start waits in the panel for Space. */
async function plays(id: string): Promise<void> {
  await podUntil('the panel shows it', () => tour().map === id && pod().mapVisible, LOAD_MS)
  await podUntil('it plays, or waits in the panel for a key', () => pod().playing || pod().hostIn === 'panel', LOAD_MS)
  if (!pod().playing) {
    const tab = () => vscode.window.tabGroups.activeTabGroup.activeTab?.input
    await podUntil('the panel is the active editor', () => tab() instanceof vscode.TabInputWebview, QUICK_MS)
    await podUntil('playing after Space', async () => {
      if (!pod().playing) await (await ui()).keyboard.press('Space')
      return podUntil('playing', () => pod().playing, 1500).catch(() => false)
    }, MOVE_MS)
  }
  await audioMoves(await frameOf(pod().hostIn === 'panel' ? 'journey' : 'listen'), id)
}

const tests = [
  test('the pull request\'s shared tour opens, its podcast found', async () => {
    await podUntil('the tour is walked', () => tour().step === 1, 20000)
    await podUntil('both podcasts are found', () => pod().journeys.length === 2, LOAD_MS)
    assert.ok(pod().journeys.includes('greeting'))
    // The podcast names the id in the tour's file ("tour"), not the one the tour is walked under: no warning.
    const file = path.join(ctx.ws, sharedTourOf(PR_BRANCH).replace(/json$/, 'podcast.json'))
    assert.deepEqual(vscode.languages.getDiagnostics(vscode.Uri.file(file)).map((d) => d.message), [])
    // The tour is still no journey of the lists.
    assert.deepEqual(ctx.api.snapshot().journeys.map((j) => j.id), ['greeting'])
  }),

  test('▶ on the tour\'s row in the Pull Request section: its podcast plays, the code follows', async () => {
    await vscode.commands.executeCommand('codeNotes.pullRequest.focus')
    const row = (await ui()).locator('.monaco-list-row', { hasText: 'Author\'s tour' }).first()
    await podUntil('the row says how long it is', async () => /2 steps · ♪ 0:40 · shown/.test((await row.textContent()) ?? ''), QUICK_MS)
    await windowShot('pr-tour-row')
    await listenOnRow('Author\'s tour')
    await plays(tourId())
    await windowShot('pr-tour-plays')
    await seekTo(20, 'step 2 while the voice tells it', at(2, 'greet.ts'))
    await pause()
  }),

  test('▶ on a journey\'s row in a pull request\'s window: its podcast plays too', async () => {
    await vscode.commands.executeCommand('codeNotes.journeys.focus')
    await listenOnRow(/^\s*Greeting/)
    await plays('greeting')
    assert.equal(pod().session, 'greeting')
    await pause()
  }),

  test('a tour\'s podcast deleted, then back: the row follows', async () => {
    const file = vscode.Uri.file(path.join(ctx.ws, sharedTourOf(PR_BRANCH).replace(/json$/, 'podcast.json')))
    const aside = vscode.Uri.file(path.join(ctx.ws, SHARED_TOURS_DIR, 'aside'))
    await vscode.workspace.fs.rename(file, aside)
    await podUntil('its podcast is gone', () => pod().journeys.length === 1, LOAD_MS)
    await vscode.workspace.fs.rename(aside, file)
    await podUntil('its podcast is back', () => pod().journeys.length === 2, LOAD_MS)
  }),
]

const chapters: Chapter[] = [
  { name: 'prWindow', file: 'prWindow.ts', tests, covers: `the window of ${PR.repo}#${PR.pr}: its tour, podcasts in it   prs/, podcast/` },
]

/** The entry point run.ts starts VS Code with (extensionTestsPath). */
export async function run(): Promise<void> {
  setMainContext(await createSuiteContext())
  await runChapters('code-notes in a pull request\'s window', chapters, { scenario: true })
  console.log('all passed')
}
