// The bridge: a local program (a controller, here helpers/wsServer.ts) drives the window over a WebSocket. It writes
// the discovery file; the extension dials it, says hello with the token and the window's folders, and answers reveal,
// journey.play, note.add, context.get and steps.show (reveal's text a transient hint; steps.show a tour of its own,
// walked without the map); it dials again after a drop and hangs up when the file goes.
// Source: src/bridge/ (the requests), src/core/bridge/ (discovery, the connection), src/notes/agentNote.ts.
import * as vscode from 'vscode'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import assert from 'assert'
import { readJson, test } from '../helpers'
import { FakeController } from '../../helpers/wsServer'
import { caretAt, closeAllEditors, ctx, journeyById, journeysTree, lenses, noteById, notePath, snap, tour, until, wsPath } from './context'
import { savingTs, writeSavingJourney } from './fixtures'

/* eslint-disable @typescript-eslint/no-explicit-any */
const bridge = () => ctx.api.bridge()
const bridgeSettings = () => vscode.workspace.getConfiguration('codeNotes.bridge')
/** The discovery file of this chapter (a machine setting: the user's settings, never the workspace's). */
const discovery = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cn-bridge-')), 'bridge.json')
let ctl: FakeController

const writeDiscovery = (c: FakeController, token = 'bridge-token') =>
  fs.writeFileSync(discovery, JSON.stringify({ url: c.url, token, name: 'Desk' }), { mode: 0o600 })
const savingUri = () => vscode.Uri.file(wsPath('src', 'saving.ts'))
/** The step card shown (its label and Markdown body), or nothing. */
const card = (): any => tour().card ?? {}

export const bridgeTests = [
  test('a controller\'s discovery file: the extension dials it and says hello with the token and its folders', async () => {
    writeSavingJourney()
    await until('the saving journey', () => journeyById('saving'))
    ctl = await new FakeController().listen()
    await bridgeSettings().update('discovery', discovery, vscode.ConfigurationTarget.Global)
    assert.equal(bridge().connected, false, 'no file: no connection')
    writeDiscovery(ctl)
    const hello: any = await ctl.until('hello', () => ctl.received.find((m) => m.type === 'hello'))
    assert.equal(hello.token, 'bridge-token')
    assert.equal(hello.client, 'code-notes')
    assert.equal(hello.protocol, 1)
    assert.deepEqual(hello.methods, ['reveal', 'journey.play', 'note.add', 'context.get', 'steps.show'])
    assert.deepEqual(hello.window.folders.map((f: any) => f.path), [ctx.ws])
    assert.equal(hello.window.remoteName, null)
    await until('connected', () => bridge().connected && bridge().file === discovery)
  }),

  test('reveal: the lines open and light, the text shows beside them as a hint until dismissed', async () => {
    await closeAllEditors()
    const notesBefore = fs.readdirSync(ctx.notesDir).sort()
    const r = await ctl.request('reveal', { file: 'src/saving.ts', start: 3, end: 8, text: 'Writes the note, then logs its id.' })
    assert.deepEqual([r.ok, r.result], [true, { start: 3, end: 8 }])
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, savingUri().fsPath)
    assert.deepEqual(snap().claudeLinks.lit, { uri: savingUri().toString(), start: 2, end: 7 })
    assert.deepEqual(bridge().hint, { uri: savingUri().toString(), start: 2, end: 7, text: 'Writes the note, then logs its id.', author: 'Desk' })
    assert.ok(!(await lenses(savingUri())).some((l) => /Writes the note/.test(l)), 'no CodeLens')
    assert.deepEqual(fs.readdirSync(ctx.notesDir).sort(), notesBefore, 'nothing written to .code-notes/')
    await vscode.commands.executeCommand('codeNotes.dismissExplanation')
    assert.equal(bridge().hint, undefined, 'dismissed (the command Esc runs)')
    // An absolute path, no text: lit, no hint; lines past the end end at the last line.
    const abs = await ctl.request('reveal', { file: wsPath('src', 'saving.ts'), start: 10, end: 99 })
    assert.equal(abs.ok, true)
    assert.deepEqual(abs.result, { start: 10, end: savingTs.length })
    assert.equal(bridge().hint, undefined)
  }),

  test('reveal: the hint goes when the caret leaves the lines, on an edit in the file, and on the next reveal', async () => {
    const show = (text: string) => ctl.request('reveal', { file: 'src/saving.ts', start: 3, end: 5, text })
    await show('one')
    const ed = vscode.window.activeTextEditor!
    caretAt(ed, 3)
    await new Promise((r) => setTimeout(r, 200))
    assert.equal(bridge().hint?.text, 'one', 'the caret within the lines: still shown')
    caretAt(ed, 8)
    await until('gone: the caret left the lines', () => !bridge().hint)

    await show('two')
    await ed.edit((b) => b.insert(new vscode.Position(0, 0), ' '))
    await until('gone: an edit in the file', () => !bridge().hint)
    await vscode.commands.executeCommand('undo')

    await show('three')
    await ctl.request('reveal', { file: 'src/saving.ts', start: 1, end: 1, text: 'four' })
    assert.equal(bridge().hint?.text, 'four', 'the next reveal replaces it')
    await ctl.request('reveal', { file: 'src/saving.ts', start: 1, end: 1 })
    assert.equal(bridge().hint, undefined, 'a reveal without text removes it')
    await vscode.commands.executeCommand('workbench.action.files.revert')
  }),

  test('reveal: a missing file, bad params and an unknown method are refused with the reason', async () => {
    assert.deepEqual(await pick(ctl.request('reveal', { file: 'src/nope.ts', start: 1 })), { ok: false, error: 'file not found: src/nope.ts' })
    assert.deepEqual(await pick(ctl.request('reveal', { file: 'src/saving.ts', start: 0 })), { ok: false, error: 'start: a line number (1-based) is needed' })
    assert.deepEqual(await pick(ctl.request('file.delete', {})), { ok: false, error: 'unknown method: file.delete' })
  }),

  test('journey.play: the journey walked from the step asked for (by number or id); an unknown one refused', async () => {
    const r = await ctl.request('journey.play', { id: 'saving', step: 2 })
    assert.deepEqual(r.result, { id: 'saving', title: 'Saving a note', step: 2, steps: 2 })
    await until('walking step 2', () => snap().tour.journey === 'saving' && snap().tour.step === 2)
    await ctl.request('journey.play', { id: 'saving', step: 'save' })
    await until('walking step 1', () => snap().tour.step === 1)
    assert.deepEqual(await pick(ctl.request('journey.play', { id: 'nope' })), { ok: false, error: 'no journey with id nope' })
    assert.deepEqual(await pick(ctl.request('journey.play', { id: 'saving', step: 5 })), { ok: false, error: 'saving has no step 5 (it has 2)' })
    await vscode.commands.executeCommand('codeNotes.endJourney')
  }),

  test('note.add: a note on the lines, the controller its author, anchored on the code; its body not sent back', async () => {
    const r = await ctl.request('note.add', { file: 'src/saving.ts', start: 4, end: 5, body: 'Is the write atomic?', session: 'desk review' })
    assert.equal(r.ok, true)
    assert.deepEqual(Object.keys(r.result).sort(), ['file', 'id'])
    assert.equal(r.result.file, 'src/saving.ts')
    await until('the note is listed', () => noteById(r.result.id))
    const n = noteById(r.result.id)
    assert.equal(n.session, 'desk review')
    assert.deepEqual(n.range, { start: 4, end: 5 })
    assert.deepEqual(n.messages.map((m: any) => [m.author, m.role, m.body]), [['Desk', 'agent', 'Is the write atomic?']])
    const onDisk = readJson(notePath(r.result.id))
    assert.equal(onDisk.anchor.text, savingTs.slice(3, 5).join('\n'), 'the text at its lines')
    assert.equal(onDisk.anchor.before, savingTs.slice(1, 3).join('\n'))
    const outside = path.join(path.dirname(discovery), 'outside.ts')
    fs.writeFileSync(outside, 'x\n')
    assert.deepEqual(await pick(ctl.request('note.add', { file: outside, start: 1, body: 'b', session: 's' })),
      { ok: false, error: 'the file is not in an open folder' })
  }),

  test('context.get: the active file, its language, what is visible and the selection; its text only when asked', async () => {
    const ed = await vscode.window.showTextDocument(savingUri())
    ed.selection = new vscode.Selection(3, 2, 4, 5)
    const r = await ctl.request('context.get')
    assert.deepEqual(r.result.file, { relative: 'src/saving.ts', absolute: savingUri().fsPath, folder: ctx.ws })
    assert.equal(r.result.languageId, 'typescript')
    assert.deepEqual(r.result.selection, { start: { line: 4, column: 3 }, end: { line: 5, column: 6 } })
    assert.ok(r.result.visible.start >= 1 && r.result.visible.end >= r.result.visible.start, JSON.stringify(r.result.visible))
    const withText = await ctl.request('context.get', { selectionText: true })
    assert.equal(withText.result.selection.text, ed.document.getText(ed.selection))
    await closeAllEditors()
    assert.deepEqual((await ctl.request('context.get')).result, { file: null })
  }),

  test('steps.show: the start step opens with its card, only its marks lit, its links and value hints; no map', async () => {
    await closeAllEditors()
    const notesBefore = fs.readdirSync(ctx.notesDir).sort()
    const r = await ctl.request('steps.show', { title: 'Saving, briefly', start: 1, steps: [
      {
        id: 'save', title: 'Saves', file: 'src/saving.ts', range: { start: 3, end: 8 },
        lead: 'It serializes the note, then writes it.', details: 'Behind More.',
        marks: [{ lines: [5, 5], match: 'write(n.path, raw)' }],
        links: [{ phrase: 'serializes', file: 'src/saving.ts', start: 4, end: 4 }],
        values: [{ name: 'raw', value: '"{…}"', file: 'src/saving.ts', line: 4, text: savingTs[3] }],
      },
      { id: 'gone', title: 'Gone', file: 'src/nope.ts', range: { start: 1, end: 1 }, lead: 'Not there.' },
      { id: 'load', title: 'Loads', file: wsPath('src', 'saving.ts'), range: { start: 10, end: 13 }, lead: 'It parses.' },
    ] })
    assert.equal(r.ok, true, JSON.stringify(r))
    assert.match(r.result.id, /^bridge-/)
    assert.deepEqual({ ...r.result, id: undefined }, {
      id: undefined, step: 1, steps: 2,
      marks: [{ step: 1, lit: 1, missed: 0 }, { step: 2, lit: 0, missed: 0 }],
      problems: ['step 2 (src/nope.ts): file not found; left out'],
    })
    await until('walking the tour', () => tour().journey === r.result.id && tour().step === 1 && card().body)
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, savingUri().fsPath)
    assert.equal(card().label, '1/2 · From Desk · Saves')
    assert.match(card().body, /It .*serializes.* the note, then writes it\./)
    assert.doesNotMatch(card().body, /Behind More/, 'details under More')
    assert.match(card().body, /codeNotes\.stepDetails/)
    assert.doesNotMatch(card().body, /podcastToggle/)
    await until('only the mark lit', () => tour().marks.length === 1)
    assert.equal(tour().marks[0].text, 'write(n.path, raw)')
    await until('the link and the value hint', () => tour().codeLinks.visible.length === 1 && tour().values.length === 1)
    assert.match(tour().values[0], /^saving\.ts:\d+: /)
    assert.equal(tour().map, undefined, 'no map')
    assert.equal(journeyById(r.result.id), undefined, 'not in the journeys list')
    assert.ok(!journeysTree().some((row) => /Saving, briefly/.test(row)), 'not in the Journeys view')
    assert.equal(bridge().tour, `code-notes-bridge:/${r.result.id}.json`)
    assert.deepEqual(fs.readdirSync(ctx.notesDir).sort(), notesBefore, 'nothing written to .code-notes/')

    // An edit in the file and a caret move don't end it.
    const ed = vscode.window.activeTextEditor!
    await ed.edit((b) => b.insert(new vscode.Position(0, 0), '// \n'))
    caretAt(ed, 15)
    await new Promise((res) => setTimeout(res, 300))
    assert.equal(tour().step, 1)
    assert.equal(bridge().tour, `code-notes-bridge:/${r.result.id}.json`)
    await vscode.commands.executeCommand('workbench.action.files.revert')

    await vscode.commands.executeCommand('codeNotes.nextStep')
    await until('step 2', () => tour().step === 2 && card().label === '2/2 · From Desk · Loads')
    assert.equal(tour().map, undefined, 'Next opens no map')
    // Esc runs End while the tour is walked (the keybinding): the tour ends and goes.
    await vscode.commands.executeCommand('codeNotes.endJourney')
    await until('ended and gone', () => !tour().touring && !bridge().tour)
  }),

  test('steps.show: one step has no Previous or Next; a reveal ends the tour; bad requests are refused', async () => {
    const one = { file: 'src/saving.ts', range: { start: 10, end: 13 }, lead: 'Parses.' }
    const r = await ctl.request('steps.show', { steps: [one] })
    assert.deepEqual([r.ok, r.result.steps, r.result.problems], [true, 1, []])
    await until('the card', () => tour().journey === r.result.id && card().body)
    assert.equal(card().label, '1/1 · From Desk · Step 1')
    assert.doesNotMatch(card().body, /codeNotes\.(nextStep|previousStep)/)
    await ctl.request('reveal', { file: 'src/saving.ts', start: 3, end: 4 })
    await until('a reveal ended it', () => !tour().touring && !bridge().tour)

    const why = async (params: unknown) => (await ctl.request('steps.show', params)).error
    assert.equal(await why({ steps: [] }), 'steps: a list of 1 to 12 steps is needed')
    assert.equal(await why({ steps: Array.from({ length: 13 }, () => one) }), 'steps: at most 12 (got 13)')
    assert.equal(await why({ steps: [{ ...one, file: 'src/nope.ts' }] }), 'no step can be shown: step 1 (src/nope.ts): file not found; left out')
    assert.equal(await why({ steps: [{ ...one, range: { start: 10, end: 99 } }] }),
      `no step can be shown: step 1 (src/saving.ts): lines 10-99 go past the end of the file (${savingTs.length} lines); left out`)
  }),

  test('steps.show: the connection closing ends the tour', async () => {
    const r = await ctl.request('steps.show', { steps: [{ file: 'src/saving.ts', range: { start: 3, end: 8 }, lead: 'Saves.' }] })
    await until('walking it', () => tour().journey === r.result.id && tour().touring)
    const before = ctl.connections
    ctl.drop()
    await until('ended and gone', () => !tour().touring && !bridge().tour)
    await ctl.until('dialled again', () => ctl.connections > before && ctl.connected)
  }),

  test('dropped: dialled again; the file gone: hung up; disabled: no dial', async () => {
    const before = ctl.connections
    ctl.drop()
    await ctl.until('dialled again', () => ctl.connections > before && ctl.received.filter((m) => m.type === 'hello').length > before)
    fs.rmSync(discovery)
    await ctl.until('hung up', () => !ctl.connected)
    await until('not connected', () => !bridge().connected && !bridge().target)
    await bridgeSettings().update('enabled', false, vscode.ConfigurationTarget.Global)
    writeDiscovery(ctl)
    const dials = bridge().dials
    await new Promise((r) => setTimeout(r, 3000))
    assert.equal(bridge().dials, dials, 'disabled: the file is not read')
    await bridgeSettings().update('enabled', undefined, vscode.ConfigurationTarget.Global)
    await ctl.until('enabled again: connected', () => ctl.connected)
    fs.rmSync(discovery)
    await bridgeSettings().update('discovery', undefined, vscode.ConfigurationTarget.Global)
    await ctl.close()
  }),
]

/** A response's ok and error (its id left out). */
const pick = async (r: Promise<{ ok: boolean; error?: string }>) => { const { ok, error } = await r; return { ok, error } }
