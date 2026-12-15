// GitHub's REST API, the few calls the comment makes: JSON in and out, files' raw text, every page of a list. A 404
// is an answer here (no such file: no tour, no journeys); any other failure is an ApiError naming the call.

/** A call GitHub refused or that never got an answer: its status (0: no answer) and one line saying which call. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export interface Github {
  /** A call with a JSON body; its JSON answer. */
  call(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<any>
  /** GET's JSON, or undefined when it is not there (404). */
  find(path: string): Promise<any>
  /** A file's text from the contents API (`/repos/…/contents/…?ref=…`), or undefined when it is not there. */
  text(path: string): Promise<string | undefined>
  /** Every item of a list, page by page (100 a page, at most MAX_PAGES pages). */
  all(path: string): Promise<any[]>
}

const PER_PAGE = 100
/** 3000 items: GitHub's own limit on a pull request's files. */
const MAX_PAGES = 30
const TIMEOUT_MS = 30_000

export function github(api: string, token: string): Github {
  const send = async (method: string, path: string, accept: string, body?: unknown): Promise<Response> => {
    let res: Response
    try {
      res = await fetch(`${api}${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: {
          authorization: `Bearer ${token}`,
          accept,
          'content-type': 'application/json',
          'user-agent': 'code-notes-pr-tour',
          'x-github-api-version': '2022-11-28',
        },
      })
    } catch (e) {
      throw new ApiError(0, `${method} ${path}: ${(e as Error).message}`)
    }
    if (!res.ok && res.status !== 404) {
      throw new ApiError(res.status, `${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`)
    }
    if (res.status === 404 && method !== 'GET') throw new ApiError(404, `${method} ${path}: 404`)
    return res
  }
  const json = async (res: Response) => {
    const t = await res.text()
    return t ? JSON.parse(t) : undefined
  }
  const find = async (path: string) => {
    const res = await send('GET', path, 'application/vnd.github+json')
    return res.status === 404 ? undefined : json(res)
  }
  return {
    async call(method, path, body) {
      const res = await send(method, path, 'application/vnd.github+json', body)
      if (res.status === 404) throw new ApiError(404, `${method} ${path}: 404`)
      return json(res)
    },
    find,
    async text(path) {
      const res = await send('GET', path, 'application/vnd.github.raw+json')
      return res.status === 404 ? undefined : res.text()
    },
    async all(path) {
      const out: any[] = []
      const sep = path.includes('?') ? '&' : '?'
      for (let page = 1; page <= MAX_PAGES; page++) {
        const items = await find(`${path}${sep}per_page=${PER_PAGE}&page=${page}`)
        if (!Array.isArray(items)) break
        out.push(...items)
        if (items.length < PER_PAGE) break
      }
      return out
    },
  }
}

/** The contents API's path of `file` in `repo` at `ref`. */
export const contentsPath = (repo: string, file: string, ref: string): string =>
  `/repos/${repo}/contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`
