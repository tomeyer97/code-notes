// Where JSON.parse stopped (src/core/json/parseError.ts): the one reader of the engine's words, used by the note, check
// and tour readers and by the PR tour action.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jsonErrorLine, jsonErrorLineCol, jsonErrorPlace, readJsonText } from '../src/core/json/parseError'

test('jsonErrorLine: from the message\'s line, or its position', () => {
  assert.equal(jsonErrorLine('{\n\nx', new SyntaxError('Unexpected token x in JSON at position 3')), 3)
  assert.equal(jsonErrorLine('', new SyntaxError('Expected property name (line 7 column 2)')), 7)
  assert.equal(jsonErrorLine('', new SyntaxError('Unexpected end')), undefined)
})

test('jsonErrorPlace: the offset and the line and column, each when the message names it', () => {
  assert.deepEqual(jsonErrorPlace('Expected \',\' in JSON at position 10 (line 2 column 4)'), { offset: 10, line: 2, col: 4 })
  assert.deepEqual(jsonErrorPlace('Unexpected token } in JSON at position 5'), { offset: 5 })
  assert.deepEqual(jsonErrorPlace('Unexpected end of JSON input'), {})
})

test('jsonErrorLineCol: the named line and column first, else those of the offset in the text', () => {
  assert.deepEqual(jsonErrorLineCol('x at position 3', '{\n "a"}'), { line: 2, col: 2 })
  assert.deepEqual(jsonErrorLineCol('x at position 99', 'ab'), { line: 1, col: 3 }, 'an offset past the end: the end')
  assert.equal(jsonErrorLineCol('x at position 3', undefined), undefined)
})

test('readJsonText: the value, or "not valid JSON (line N)"', () => {
  assert.deepEqual(readJsonText('{"a":1}'), { ok: true, json: { a: 1 } })
  const bad = readJsonText('{\n"a" 1}')
  assert.equal(bad.ok, false)
  assert.equal(!bad.ok && bad.why, 'not valid JSON (line 2)')
})
