// The bridge tour (src/journeys/bridgeTours.ts) and its life (src/bridge/tourLife.ts), with fake ports: one per
// window, replaced by the next, dropped when its walk ends, on a reveal or when the connection closes; kept apart
// from the journey files.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type * as vscode from 'vscode'
import { BridgeTours, bridgeTourId } from '../src/journeys/bridgeTours'
import { BridgeTourLife } from '../src/bridge/tourLife'
import type { LoadedJourney } from '../src/journeys/steps'

const URI = 'code-notes-bridge:/bridge-shop.json'
const folder = { uri: { toString: () => 'file:///w/shop', path: '/w/shop' }, name: 'shop', index: 0 } as unknown as vscode.WorkspaceFolder
const journey = (title: string, files = ['src/a.ts']) => ({
  version: 2, id: 'bridge', title, question: title, summary: '',
  nodes: [{ id: 'file-1', kind: 'module', label: 'a.ts', summary: '' }], edges: [],
  steps: files.map((file, i) => ({ id: `s${i + 1}`, title: `Step ${i + 1}`, node: 'file-1', file, range: { start: 1, end: 2 }, lead: 'L' })),
})

function makeTours() {
  const seen = { located: [] as string[], changes: 0 }
  const tours = new BridgeTours({
    locate: async (lj) => { seen.located.push(lj.j.title) },
    changed: () => { seen.changes++ },
  }, 'bridge-shop', { toString: () => URI } as vscode.Uri)
  return { tours, seen }
}

/** The tours and their life, with a walk that is on `walking` (a key) until it is ended. */
function makeLife() {
  const { tours, seen } = makeTours()
  const walk = { on: undefined as string | undefined, ended: 0, ctx: [] as boolean[] }
  const life = new BridgeTourLife({
    tours,
    walked: () => walk.on,
    endWalk: async () => { walk.ended++; walk.on = undefined },
    setWalked: (on) => walk.ctx.push(on),
  })
  return { tours, seen, walk, life }
}

const shown = async (p: Promise<{ ok: boolean; value?: LoadedJourney }>) => {
  const r = await p
  assert.ok(r.ok && r.value)
  return r.value
}

test('a tour: in memory, a fixed id and synthetic URI, flagged with its controller, its steps located', async () => {
  const { tours, seen } = makeTours()
  const lj = await shown(tours.show(folder, journey('Why'), 'Desk'))
  assert.equal(lj.j.id, 'bridge-shop')
  assert.equal(lj.key, URI)
  assert.equal(lj.uri.toString(), URI)
  assert.deepEqual(lj.bridge, { from: 'Desk' })
  assert.equal(lj.check, undefined)
  assert.equal(lj.j.commit, undefined)
  assert.deepEqual(lj.at, [{ start: 1, end: 2, stale: false }])
  assert.deepEqual(seen, { located: ['Why'], changes: 1 })
  assert.deepEqual([...tours.listed.keys()], [URI])
})

test('replaced: the next tour takes the same key; there is never more than one', async () => {
  const { tours } = makeTours()
  await shown(tours.show(folder, journey('One'), 'Desk'))
  const two = await shown(tours.show(folder, journey('Two', ['src/a.ts', 'src/b.ts']), 'Desk'))
  assert.equal(tours.listed.size, 1)
  assert.equal(tours.current, two)
  assert.equal(tours.listed.get(URI)?.j.title, 'Two')
  assert.equal(two.j.steps.length, 2)
})

test('a journey that can\'t be read is refused, the tour shown stays', async () => {
  const { tours } = makeTours()
  const one = await shown(tours.show(folder, journey('One'), 'Desk'))
  const bad = await tours.show(folder, { version: 2, nodes: [] }, 'Desk')
  assert.equal(bad.ok, false)
  assert.equal(tours.current, one)
})

test('dropped: gone from the list; dropping nothing changes nothing', async () => {
  const { tours, seen } = makeTours()
  await shown(tours.show(folder, journey('One'), 'Desk'))
  assert.equal(tours.drop(), true)
  assert.equal(tours.listed.size, 0)
  assert.equal(tours.current, undefined)
  assert.equal(tours.drop(), false)
  assert.equal(seen.changes, 2)
})

test('the window\'s id: from its name, the same each time; no name: bridge-window', () => {
  assert.equal(bridgeTourId('shop'), 'bridge-shop')
  assert.equal(bridgeTourId('My Shop (Workspace)'), 'bridge-my-shop-workspace')
  assert.equal(bridgeTourId(undefined), 'bridge-window')
  assert.equal(bridgeTourId('***'), 'bridge-window')
})

test('the life: the connection closing ends the walk on the tour and drops it', async () => {
  const { tours, walk, life } = makeLife()
  await shown(life.show(folder, journey('One'), 'Desk'))
  walk.on = URI
  life.walkChanged()
  assert.deepEqual(walk.ctx, [true], 'walked: Esc ends it')
  await life.end()
  assert.equal(walk.ended, 1)
  assert.equal(tours.current, undefined)
  assert.deepEqual(walk.ctx, [true, false])
  await life.end()
  assert.equal(walk.ended, 1, 'nothing left to end')
})

test('the life: a tour not walked (yet) is dropped on close without ending another walk', async () => {
  const { tours, walk, life } = makeLife()
  await shown(life.show(folder, journey('One'), 'Desk'))
  walk.on = 'file:///w/shop/journeys/other.json'
  life.walkChanged()
  assert.ok(tours.current, 'not walked yet: it stays (the walk opens it next)')
  await life.end()
  assert.equal(walk.ended, 0, 'another journey\'s walk goes on')
  assert.equal(tours.current, undefined)
})

test('the life: once walked, the walk leaving it (End, Esc, Finish, another journey) drops it', async () => {
  const { tours, walk, life } = makeLife()
  await shown(life.show(folder, journey('One'), 'Desk'))
  walk.on = URI
  life.walkChanged()
  walk.on = undefined
  life.walkChanged()
  assert.equal(tours.current, undefined)
  assert.deepEqual(walk.ctx, [true, false])
})

test('the life: a new tour while one is walked replaces it; the walk stays on the window\'s tour', async () => {
  const { tours, walk, life } = makeLife()
  await shown(life.show(folder, journey('One'), 'Desk'))
  walk.on = URI
  life.walkChanged()
  const two = await shown(life.show(folder, journey('Two'), 'Desk'))
  life.walkChanged()
  assert.equal(tours.current, two)
  assert.equal(walk.ended, 0)
})
