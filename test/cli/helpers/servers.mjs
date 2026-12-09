// Local HTTP servers standing in for the APIs the CLI calls: one factory (fakeServer), every request recorded in one
// shape. The forges' APIs are built on it in forges.mjs.
import http from 'node:http'

/** An answer's body sent as it is, not as JSON (a file's raw text): `[200, raw(text)]`. */
const RAW = Symbol('raw')
export const raw = (text) => ({ [RAW]: text })

/**
 * A local JSON server answering with `handle(method, path, body, headers, query)` → [status, json, responseHeaders?]
 * (undefined: 404; `query`: URLSearchParams). Every request is recorded in `calls` as { method, path, query, body,
 * headers }. Returns { url, calls, close }.
 */
export async function fakeServer(handle) {
  const calls = []
  const srv = http.createServer((req, res) => {
    let b = ''
    req.on('data', (x) => { b += x })
    req.on('end', () => {
      const [p, q = ''] = req.url.split('?')
      const body = b ? JSON.parse(b) : undefined
      calls.push({ method: req.method, path: p, query: q, body, headers: req.headers })
      const [status, json, headers = {}] = handle(req.method, p, body, req.headers, new URLSearchParams(q)) ?? [404, {}]
      res.statusCode = status
      const text = json?.[RAW] !== undefined
      for (const [k, v] of Object.entries({ 'content-type': text ? 'text/plain' : 'application/json', ...headers })) res.setHeader(k, v)
      res.end(text ? json[RAW] : json === null ? '' : JSON.stringify(json ?? {}))
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${srv.address().port}`, calls, close: () => srv.close() }
}

/** A handler for fakeServer from a table: "METHOD path" → a value, or (body) => value; answered with 200. */
export const routes = (table) => (method, p, body) => {
  const h = table[`${method} ${p}`]
  if (h !== undefined) return [200, typeof h === 'function' ? h(body) : h]
}

/** The Anthropic Messages API, replying `text` to every request. */
export const fakeAnthropic = (text) => fakeServer(routes({
  'POST /v1/messages': { stop_reason: 'end_turn', content: [{ type: 'text', text }] },
}))

/** A git remote over HTTP that wants a password (401 to everything). */
export const remoteWantingPassword = () => fakeServer(() => [401, null, { 'www-authenticate': 'Basic realm="git"' }])
