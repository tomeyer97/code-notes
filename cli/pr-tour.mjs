#!/usr/bin/env node
// Code Notes PR tours: keeps one "Tour this PR in VS Code" comment on a pull request (docs/pr-tours.md). One file,
// Node >= 18, no dependencies; only GitHub API calls (it never checks out or runs the pull request's code).
//
// Generated from cli/pr-tour/*.ts by scripts/build/prTour.mjs (npm run build): edit those, not this file.

// cli/pr-tour/index.ts
import fs2 from "node:fs";
import { fileURLToPath } from "node:url";

// src/core/prLink.ts
var PR_LINK_OPTIONAL = ["branch", "base", "author"];
var PR_LINK_PARAMS = ["repo", "pr", "head", ...PR_LINK_OPTIONAL, "host"];
var DEFAULT_HOST = "github.com";
var REPO = "tomeyer97/code-notes";
var ACTION = `${REPO}/action`;
var OPEN_PAGE = `https://${REPO.replace("/", ".github.io/")}/open/`;
var OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
var NAME = /^[A-Za-z0-9._-]{1,100}$/;
var PR_NUMBER = /^[1-9][0-9]{0,8}$/;
var SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
var isCommitSha = (v) => SHA.test(v);
var shortSha = (sha) => sha.slice(0, 7);
var isCommitOrShortSha = (v) => /^[0-9a-f]{7,64}$/.test(v);
var LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?$/;
var HOST = /^[a-z0-9](?:[a-z0-9.-]{0,252})(?::[0-9]{1,5})?$/;
function validRepo(repo) {
  const [owner, name, ...rest] = repo.split("/");
  return !rest.length && OWNER.test(owner ?? "") && NAME.test(name ?? "") && !/^\.+$/.test(name);
}
function validBranch(b) {
  return b.length > 0 && b.length <= 255 && !/[\x00-\x20\x7f~^:?*[\\]/.test(b) && !b.startsWith("-") && !b.startsWith("/") && !b.endsWith("/") && !b.endsWith(".") && !b.endsWith(".lock") && !b.includes("..") && !b.includes("//") && !b.includes("@{") && b !== "@" && !b.split("/").some((p) => p.startsWith("."));
}
var CHECKS = {
  repo: validRepo,
  pr: (v) => PR_NUMBER.test(v),
  head: isCommitSha,
  branch: validBranch,
  base: validBranch,
  author: (v) => LOGIN.test(v),
  host: (v) => HOST.test(v)
};
var validLinkValue = (k, v) => CHECKS[k](v);
function validOptionals(values) {
  const out = {};
  for (const k of PR_LINK_OPTIONAL) if (validLinkValue(k, values[k])) out[k] = values[k];
  return out;
}
function prLinkQuery(l) {
  const q = new URLSearchParams();
  q.set("repo", l.repo);
  q.set("pr", String(l.pr));
  q.set("head", l.head);
  for (const k of PR_LINK_OPTIONAL) if (l[k]) q.set(k, l[k]);
  if (l.host !== DEFAULT_HOST) q.set("host", l.host);
  return q.toString();
}
var prOpenUrl = (l, page = OPEN_PAGE) => `${page}#${prLinkQuery(l)}`;
function validOpenPage(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return void 0;
  }
  if (u.protocol !== "https:" || !u.hostname || u.username || u.password || u.hash || url.includes("#")) return void 0;
  return u.href;
}

// cli/pr-tour/api.ts
var ApiError = class extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
  status;
};
var PER_PAGE = 100;
var MAX_PAGES = 30;
var TIMEOUT_MS = 3e4;
function github(api, token) {
  const send = async (method, path, accept, body) => {
    let res;
    try {
      res = await fetch(`${api}${path}`, {
        method,
        body: body === void 0 ? void 0 : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${token}`, accept, "content-type": "application/json", "user-agent": "code-notes-pr-tour", "x-github-api-version": "2022-11-28" }
      });
    } catch (e) {
      throw new ApiError(0, `${method} ${path}: ${e.message}`);
    }
    if (!res.ok && res.status !== 404) throw new ApiError(res.status, `${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    if (res.status === 404 && method !== "GET") throw new ApiError(404, `${method} ${path}: 404`);
    return res;
  };
  const json = async (res) => {
    const t = await res.text();
    return t ? JSON.parse(t) : void 0;
  };
  const find = async (path) => {
    const res = await send("GET", path, "application/vnd.github+json");
    return res.status === 404 ? void 0 : json(res);
  };
  return {
    async call(method, path, body) {
      const res = await send(method, path, "application/vnd.github+json", body);
      if (res.status === 404) throw new ApiError(404, `${method} ${path}: 404`);
      return json(res);
    },
    find,
    async text(path) {
      const res = await send("GET", path, "application/vnd.github.raw+json");
      return res.status === 404 ? void 0 : res.text();
    },
    async all(path) {
      const out = [];
      const sep = path.includes("?") ? "&" : "?";
      for (let page = 1; page <= MAX_PAGES; page++) {
        const items = await find(`${path}${sep}per_page=${PER_PAGE}&page=${page}`);
        if (!Array.isArray(items)) break;
        out.push(...items);
        if (items.length < PER_PAGE) break;
      }
      return out;
    }
  };
}
var contentsPath = (repo, file, ref) => `/repos/${repo}/contents/${file.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref)}`;

// src/core/format/versions.ts
var VERSIONS = {
  /** A journey (`<slug>.json`): v1 (steps as notes) is refused with a reason; it needs migrating. */
  journey: 2,
  /** A podcast (`<slug>.podcast.json`). */
  podcast: 1,
  /** A note (`.code-notes/*.json`): a file without `version` is version 1; the extension writes it. */
  note: 1,
  /** An understanding check (`understanding/<branch>.json`). */
  check: 1
};

// cli/understanding/constants.ts
var DIR = "understanding";
var REPO_URL = "https://github.com/tomeyer97/code-notes";
var DOCS_URL = `${REPO_URL}/blob/main/docs/understanding-check.md`;
var CI_URL = `${DOCS_URL}#in-ci`;
var SKILL_URL = `${REPO_URL}/tree/main/skills/understanding-check`;

// cli/understanding/checkFile.ts
function slugOf(branch) {
  return String(branch).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "branch";
}
var fileFor = (branch) => `${DIR}/${slugOf(branch)}.json`;

// cli/pr-tour/tour.ts
var tourFileFor = (branch) => `.code-notes/tours/${slugOf(branch)}.json`;
var isProblem = (t) => !!t && "problem" in t;
async function sharedTour(gh, ctx) {
  const read = async (file2) => readJson(await gh.text(contentsPath(ctx.repo, file2, ctx.head)));
  const checkFile = fileFor(ctx.headRef);
  const check = await read(checkFile);
  let file = checkFile;
  let found = check.ok ? tourIn(check.value?.journey, file, check.value?.head) : void 0;
  if (!found) {
    file = tourFileFor(ctx.headRef);
    const t = await read(file);
    found = t.ok ? tourIn(t.value, file) ?? { problem: "unreadable", file } : t.missing ? void 0 : { problem: "unreadable", file, line: t.line };
  }
  if (!found || isProblem(found)) return found;
  const by = await committer(gh, ctx, file);
  return { ...found, ...by ? { by } : {} };
}
function tourIn(tour, file, fallback) {
  if (typeof tour?.version === "number" && tour.version > VERSIONS.journey) return { problem: "newer", file, version: tour.version };
  if (!Array.isArray(tour?.steps) || !tour.steps.length) return void 0;
  const commit = [tour.commit, fallback].find((c) => typeof c === "string" && isCommitOrShortSha(c));
  return { steps: tour.steps.length, ...commit ? { commit } : {} };
}
async function committer(gh, ctx, file) {
  const list = await gh.find(`/repos/${ctx.repo}/commits?sha=${ctx.head}&path=${encodeURIComponent(file)}&per_page=1`);
  const login = Array.isArray(list) ? list[0]?.author?.login : void 0;
  return typeof login === "string" && login ? login : void 0;
}
function readJson(text) {
  if (text === void 0) return { ok: false, missing: true };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (e) {
    const msg = e.message;
    const at = /line (\d+)/.exec(msg) ? Number(/line (\d+)/.exec(msg)[1]) : void 0;
    const pos = /position (\d+)/.exec(msg);
    const line2 = at ?? (pos ? text.slice(0, Number(pos[1])).split("\n").length : void 0);
    return { ok: false, missing: false, ...line2 ? { line: line2 } : {} };
  }
}

// cli/pr-tour/body.ts
var MARKER = "<!-- code-notes-pr-tour -->";
var BADGE_TEXT = "Tour this PR in VS Code";
var OPEN_TEXT = "Open in VS Code";
var NO_TOUR = "Opens this PR in VS Code · no tour yet";
var CHECK_NAME = "PR tour";
var badgeUrl = (ref) => `https://raw.githubusercontent.com/${REPO}/${ref}/action/tour-badge.svg?sanitize=true`;
function commentBody(p) {
  const lines = p.small ? smallLines(p) : tourLines(p);
  return `${lines.join("\n")}

${MARKER}
`;
}
function smallLines(p) {
  const open = `[${OPEN_TEXT}](${prOpenUrl(p.link, p.openPage)})`;
  return [[open, ...p.tour ? [statusLine(p.tour)] : []].join(" · ")];
}
function tourLines(p) {
  const badge = `[![${BADGE_TEXT}](${badgeUrl(p.ref)})](${prOpenUrl(p.link, p.openPage)})`;
  return [badge, statusLine(p.tour), ...p.journeys.length ? [journeysLine(p)] : []];
}
var journeysLine = (p) => `Journeys that walk this code: ${p.journeys.map((j) => journeyLink(p, j)).join(" · ")}`;
function checkRunText(p) {
  const detailsUrl = prOpenUrl(p.link, p.openPage);
  const status = p.tour ? statusLine(p.tour) : p.small ? "" : NO_TOUR;
  const summary = [`[${p.small ? OPEN_TEXT : BADGE_TEXT}](${detailsUrl})`, ...status ? [status] : []].join("\n\n");
  const ready = !!p.tour && !isProblem(p.tour);
  return { title: titleOf(p), summary, conclusion: ready ? "success" : "neutral", detailsUrl };
}
function titleOf(p) {
  const t = p.tour;
  if (isProblem(t)) return t.problem === "newer" ? "Tour needs a newer Code Notes" : "Tour can't be read";
  if (t) return `Tour ready · ${count(t.steps, "step")}`;
  return p.small ? "Small change" : "No tour yet";
}
function statusLine(tour) {
  if (!tour) return NO_TOUR;
  if (isProblem(tour)) return problemLine(tour);
  const parts = [`Tour${byWhom(tour.by)}`, count(tour.steps, "step")];
  if (tour.commit) parts.push(`for ${shortSha(tour.commit)}`);
  return parts.join(" · ");
}
function problemLine(t) {
  if (t.problem === "newer") return `The tour in \`${t.file}\` is format v${t.version}: it needs a newer Code Notes`;
  return `The tour in \`${t.file}\`${t.line ? ` (line ${t.line})` : ""} can't be read: fix or delete it`;
}
function byWhom(login) {
  if (!login) return "";
  return validLinkValue("author", login) ? ` by \`${login}\`` : " by the author";
}
var count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function journeyLink(p, j) {
  const file = j.file.split("/").map(encodeURIComponent).join("/");
  const lines = j.range.end > j.range.start ? `L${j.range.start}-L${j.range.end}` : `L${j.range.start}`;
  return `[${plain(j.title)}](${p.web}/${p.link.repo}/blob/${p.baseSha}/${file}#${lines}) step ${j.step}`;
}
function plain(title) {
  const one = title.replace(/\s+/g, " ").trim();
  const short = one.length > 80 ? `${one.slice(0, 79)}…` : one;
  return short.replace(/[\\`*_{}[\]()<>#+!|~@]/g, (c) => `\\${c}`);
}

// src/core/prDiffMap.ts
var HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
function hunkOf(m) {
  const count2 = (c) => c === void 0 ? 1 : +c;
  return { oldStart: +m[1], oldCount: count2(m[2]), newStart: +m[3], newCount: count2(m[4]) };
}
function hunksOf(patch) {
  const out = [];
  for (const line2 of patch.split("\n")) {
    const m = HUNK.exec(line2);
    if (m) out.push({ ...hunkOf(m), lines: [] });
    else out.at(-1)?.lines.push(line2);
  }
  return out;
}

// src/core/prSize.ts
var TINY_CODE_LINES = 20;
var DOC_EXT = /\.(md|mdx|markdown|txt|rst|adoc)$/i;
var DOC_NAME = /(^|\/)(LICENSE|LICENCE|NOTICE|AUTHORS|CODEOWNERS|CHANGELOG)(\.[^/]*)?$/i;
var DOC_DIR = /^(docs?|documentation)\//i;
var isDocFile = (path) => DOC_EXT.test(path) || DOC_NAME.test(path) || DOC_DIR.test(path);
function changeSize(files) {
  const code = files.filter((f) => !isDocFile(f.path));
  const codeLines = code.reduce((n, f) => n + f.added + f.removed, 0);
  const docsOnly = files.length > 0 && code.length === 0;
  return { codeLines, docsOnly, small: docsOnly || codeLines < TINY_CODE_LINES };
}

// cli/pr-tour/changes.ts
async function pullChanges(gh, ctx) {
  return changesOf(await gh.all(`/repos/${ctx.repo}/pulls/${ctx.pr}/files`));
}
function changesOf(pull) {
  const files = [];
  for (const f of pull) {
    if (f.status === "added" || typeof f.patch !== "string") continue;
    const weights = changedWeights(f.patch);
    if (!weights.size) continue;
    files.push({ file: f.previous_filename ?? f.filename, spans: toRanges(sortedLines(weights)), weights });
  }
  const size = changeSize(pull.map((f) => ({ path: f.filename, added: Number(f.additions) || 0, removed: Number(f.deletions) || 0 })));
  return { files, size };
}
function changedLines(patch) {
  return toRanges(sortedLines(changedWeights(patch)));
}
function changedWeights(patch) {
  const weights = /* @__PURE__ */ new Map();
  const add = (line2) => weights.set(line2, (weights.get(line2) ?? 0) + 1);
  for (const hunk of hunksOf(patch)) {
    let old = hunk.oldStart + (hunk.oldCount === 0 ? 1 : 0);
    for (const line2 of hunk.lines) {
      if (line2.startsWith("-")) add(old++);
      else if (line2.startsWith("+")) add(Math.max(1, old - 1));
      else if (line2.startsWith(" ")) old++;
    }
  }
  return weights;
}
var sortedLines = (weights) => [...weights.keys()].sort((a, b) => a - b);
function toRanges(sorted) {
  const ranges = [];
  for (const n of sorted) {
    const last = ranges.at(-1);
    if (last && n <= last.end + 1) last.end = Math.max(last.end, n);
    else ranges.push({ start: n, end: n });
  }
  return ranges;
}

// cli/pr-tour/checkRun.ts
async function upsertCheckRun(gh, ctx, t) {
  const want = {
    name: CHECK_NAME,
    details_url: t.detailsUrl,
    status: "completed",
    conclusion: t.conclusion,
    output: { title: t.title, summary: t.summary }
  };
  const found = await gh.find(`/repos/${ctx.repo}/commits/${ctx.head}/check-runs?check_name=${encodeURIComponent(CHECK_NAME)}`);
  const mine = (Array.isArray(found?.check_runs) ? found.check_runs : []).find((c) => c?.name === CHECK_NAME);
  if (!mine) {
    await gh.call("POST", `/repos/${ctx.repo}/check-runs`, { ...want, head_sha: ctx.head });
    return "created";
  }
  const same = mine.details_url === t.detailsUrl && mine.conclusion === t.conclusion && mine.output?.title === t.title && mine.output?.summary === t.summary;
  if (same) return "unchanged";
  await gh.call("PATCH", `/repos/${ctx.repo}/check-runs/${mine.id}`, want);
  return "updated";
}

// cli/pr-tour/comment.ts
async function upsertComment(gh, ctx, body) {
  const issue = `/repos/${ctx.repo}/issues`;
  const comments = await gh.all(`${issue}/${ctx.pr}/comments`);
  const mine = comments.find((c) => typeof c?.body === "string" && c.body.includes(MARKER));
  if (!mine) {
    await gh.call("POST", `${issue}/${ctx.pr}/comments`, { body });
    return "created";
  }
  if (mine.body === body) return "unchanged";
  await gh.call("PATCH", `${issue}/comments/${mine.id}`, { body });
  return "updated";
}

// cli/pr-tour/env.ts
import fs from "node:fs";
var DEFAULT_JOURNEYS_FOLDER = "journeys";
var JOURNEYS_VAR = "PR_TOUR_JOURNEYS_FOLDER";
var ACTION_REF_VAR = "PR_TOUR_ACTION_REF";
var OPEN_PAGE_VAR = "PR_TOUR_OPEN_PAGE";
var REF = /^(?!.*\.\.)(?!\/)[\w./-]{1,255}$/;
function isFolderInside(folder) {
  return folder.split("/").every((part) => /^[\w.-]+$/.test(part) && part !== "." && part !== "..");
}
function readContext(env, version) {
  const token = env.GITHUB_TOKEN;
  if (!token) return fail("GITHUB_TOKEN is not set (the action passes its token input)");
  const repo = env.GITHUB_REPOSITORY ?? "";
  if (!validRepo(repo)) return fail("GITHUB_REPOSITORY is not set to owner/name");
  const ev = readEvent(env.GITHUB_EVENT_PATH);
  if (typeof ev === "string") return fail(ev);
  const folder = (env[JOURNEYS_VAR] || DEFAULT_JOURNEYS_FOLDER).replace(/\/+$/, "");
  if (!isFolderInside(folder)) return fail(`journeys-folder "${folder}" is not a folder inside the repository`);
  const page = env[OPEN_PAGE_VAR]?.trim() || OPEN_PAGE;
  const openPage = validOpenPage(page);
  if (!openPage) return fail(`open-page "${page}" is not an https URL (without a #fragment)`);
  const web = webOf(env.GITHUB_SERVER_URL);
  if (!web) return fail(`GITHUB_SERVER_URL "${env.GITHUB_SERVER_URL}" is not a URL`);
  const base = {
    repo,
    host: web.host,
    web: web.origin,
    api: (env.GITHUB_API_URL || "https://api.github.com").replace(/\/+$/, ""),
    token,
    journeysFolder: folder,
    actionRef: actionRef(env, version),
    openPage
  };
  return "branch" in ev ? { kind: "push", branch: ev.branch, base } : contextFromPull(base, ev.pull);
}
function contextFromPull(base, pull) {
  const part = pullPart(pull);
  return typeof part === "string" ? fail(part) : { kind: "pr", ctx: { ...base, ...part } };
}
function actionRef(env, version) {
  const ref = (env[ACTION_REF_VAR] || env.GITHUB_ACTION_REF || "").replace(/^refs\/(?:heads|tags)\//, "");
  return REF.test(ref) ? ref : `v${version}`;
}
function readEvent(file) {
  if (!file) return "GITHUB_EVENT_PATH is not set: run it in a GitHub workflow";
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return `can't read the event file: ${e.message}`;
  }
  if (ev?.pull_request) return { pull: ev.pull_request };
  const ref = typeof ev?.ref === "string" ? ev.ref : "";
  if (ref.startsWith("refs/heads/") && ref.length > "refs/heads/".length) return { branch: ref.slice("refs/heads/".length) };
  return "not a pull request event or a push to a branch: run it on pull_request_target (or pull_request) and push";
}
function pullPart(p) {
  const part = {
    pr: Number(p?.number),
    head: String(p?.head?.sha ?? ""),
    headRef: String(p?.head?.ref ?? ""),
    baseRef: String(p?.base?.ref ?? ""),
    baseSha: String(p?.base?.sha ?? ""),
    author: String(p?.user?.login ?? "")
  };
  if (!Number.isInteger(part.pr) || part.pr < 1) return "the event has no pull request number";
  if (!isCommitSha(part.head) || !isCommitSha(part.baseSha)) return "the event has no head or base commit";
  return part;
}
function webOf(server) {
  try {
    const u = new URL(server || "https://github.com");
    return { host: u.host.toLowerCase(), origin: u.origin };
  } catch {
    return void 0;
  }
}
var fail = (why) => ({ kind: "error", why });

// src/core/anchors/kinds.ts
var str = (v) => typeof v === "string" ? v : "";
function readAnchor(v) {
  if (!v || typeof v !== "object") return void 0;
  if (v.v === 3) return readCompact(v);
  return typeof v.text === "string" ? { text: v.text, before: str(v.before), after: str(v.after) } : void 0;
}
function readCompact(v) {
  if (typeof v.head !== "string" || !v.head.trim()) return void 0;
  const lines = Number.isInteger(v.lines) && v.lines > 0 ? v.lines : v.head.split("\n").length;
  return {
    v: 3,
    head: v.head,
    tail: str(v.tail) || v.head.split("\n").pop(),
    lines,
    hash: str(v.hash),
    before: str(v.before),
    after: str(v.after)
  };
}

// src/core/format/result.ts
var accepted = (value) => ({ ok: true, value });
var refused = (why) => ({ ok: false, why });
function parseJson(raw) {
  try {
    return accepted(JSON.parse(raw));
  } catch (e) {
    return refused(`not valid JSON (${e.message})`);
  }
}

// src/core/format/read.ts
var str2 = (v) => typeof v === "string" ? v : "";
var isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
var line = (x) => Number.isInteger(x) && x >= 1 ? x : void 0;
var opt = (keep, k, v) => keep ? { [k]: v } : {};
var optTrimmed = (k, v) => opt(str2(v).trim(), k, str2(v).trim());

// src/core/format/journeyModel.ts
var KINDS = ["system", "module", "external", "store", "function"];
var FORMAT_VERSION = VERSIONS.journey;
var MAX_REFS = 3;
var MAX_BOXES = 7;
var MAX_NODE_LABEL = 30;
var LABEL_PREVIEW = 24;
var Problems = class {
  all = [];
  /** Steps left out: the walk would miss them (a check's tour refuses them). */
  stepsLeftOut = [];
  note(text) {
    this.all.push(text);
  }
  leftOut(text) {
    this.all.push(text);
    this.stepsLeftOut.push(text);
  }
};
function readNode(n, ids) {
  if (!n || typeof n.id !== "string" || !n.id) return "a node without an id was left out";
  if (ids.has(n.id)) return `node "${n.id}" is defined twice (the second one was left out)`;
  const at = readAt(n.at);
  return {
    id: n.id,
    kind: KINDS.includes(n.kind) ? n.kind : "module",
    label: str2(n.label) || n.id,
    summary: str2(n.summary),
    ...optTrimmed("blurb", n.blurb),
    ...optTrimmed("path", n.path),
    ...opt(typeof n.parent === "string" && n.parent, "parent", n.parent),
    ...opt(n.lane === "main" || n.lane === "side", "lane", n.lane),
    ...opt(at, "at", at)
  };
}
function readAt(at) {
  if (!at || typeof at.file !== "string" || !Number.isInteger(at.start)) return void 0;
  const anchor = readAnchor(at.anchor);
  return { file: at.file, start: at.start, end: Number.isInteger(at.end) ? at.end : at.start, ...opt(anchor, "anchor", anchor) };
}
function dropBadParents(nodes, problems) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    const seen = /* @__PURE__ */ new Set([n.id]);
    for (let p = n.parent; p; p = byId.get(p)?.parent) {
      if (!byId.has(p) || seen.has(p)) {
        problems.note(`node "${n.id}": parent "${p}" ${byId.has(p) ? "makes a loop" : "doesn't exist"}`);
        delete n.parent;
        break;
      }
      seen.add(p);
    }
  }
}
function readEdge(e, nodes) {
  const label = (id) => {
    const n = nodes.find((x) => x.id === id);
    return n ? `"${n.label}"` : `a box that doesn't exist ("${id ?? "?"}")`;
  };
  const exists = (id) => nodes.some((n) => n.id === id);
  if (e && e.from === e.to) return `an arrow from ${label(e.from)} to itself is hidden`;
  if (!e || !exists(e.from) || !exists(e.to)) return `an arrow from ${label(e?.from)} to ${label(e?.to)} is hidden`;
  return { from: e.from, to: e.to, label: str2(e.label), ...optTrimmed("detail", e.detail), ...opt(e.async, "async", true) };
}
function stepProblem(s, ids) {
  if (!s) return "is empty";
  if (!ids.has(s.node)) return `is in an unknown box "${s.node}"`;
  if (!str2(s.file).trim()) return "has no file";
  if (!(s.range && line(s.range.start))) return "has no line range";
  return "";
}
function readLinks(v) {
  if (!Array.isArray(v)) return [];
  const usable = (l) => l && typeof l.phrase === "string" && l.phrase.trim() && typeof l.file === "string" && Number.isInteger(l.start) && l.start >= 1;
  return v.filter(usable).map((l) => ({
    phrase: l.phrase.trim(),
    file: l.file.trim(),
    start: l.start,
    end: Math.max(l.start, Number.isInteger(l.end) ? l.end : l.start),
    text: typeof l.text === "string" ? l.text : ""
  }));
}
function readValues(v) {
  if (!Array.isArray(v)) return [];
  const usable = (x) => x && typeof x.name === "string" && x.name.trim() && typeof x.value === "string" && typeof x.file === "string" && Number.isInteger(x.line) && x.line >= 1;
  const oneLine2 = (s) => s.replace(/\s+/g, " ").trim();
  return v.filter(usable).map((x) => ({
    name: x.name.trim(),
    value: oneLine2(x.value),
    file: x.file.trim(),
    line: x.line,
    text: typeof x.text === "string" ? x.text : "",
    ...typeof x.note === "string" && x.note.trim() ? { note: oneLine2(x.note) } : {}
  }));
}
var readScene = (v) => isObj(v) && Array.isArray(v.beats) && Array.isArray(v.actors) && v.beats.length ? v : void 0;
function readStep(s, n, stepIds, problems) {
  const start = line(s.range.start);
  const end = Math.max(start, line(s.range.end) ?? start);
  const refs = (Array.isArray(s.refs) ? s.refs : []).filter((r) => typeof r === "string" && r.trim()).map((r) => r.trim());
  if (refs.length > MAX_REFS) problems.note(`step ${n}: ${refs.length} references (at most ${MAX_REFS} are shown)`);
  let id = str2(s.id).trim() || `#${n}`;
  if (stepIds.has(id)) {
    problems.note(`step ${n}: id "${id}" is used twice`);
    id = `#${n}`;
  }
  stepIds.add(id);
  const anchor = readAnchor(s.anchor);
  const links = readLinks(s.links);
  const values = readValues(s.values);
  const scene = readScene(s.scene);
  return {
    id,
    n,
    title: str2(s.title).trim() || `Step ${n}`,
    node: s.node,
    file: str2(s.file).trim(),
    range: { start, end },
    ...opt(anchor, "anchor", anchor),
    lead: str2(s.lead).trim(),
    ...optTrimmed("details", s.details),
    refs: refs.slice(0, MAX_REFS),
    ...opt(links.length, "links", links),
    ...opt(values.length, "values", values),
    ...opt(s.marks !== void 0, "marks", s.marks),
    ...opt(scene, "scene", scene)
  };
}
function readSteps(written, ids, problems) {
  const usable = written.filter((s, i) => {
    const why = stepProblem(s, ids);
    if (why) problems.leftOut(`step ${i + 1}${s?.title ? ` ("${str2(s.title)}")` : ""} ${why}: left out`);
    return !why;
  });
  const stepIds = /* @__PURE__ */ new Set();
  return usable.map((s, i) => readStep(s, i + 1, stepIds, problems));
}
var OLD_FORMAT = "format v";
function versionProblem(version) {
  if (version === FORMAT_VERSION) return void 0;
  if (typeof version === "number" && version > FORMAT_VERSION) {
    return `format v${version} is newer than this extension reads (v${FORMAT_VERSION})`;
  }
  return `${OLD_FORMAT}${version ?? 1} (steps as notes): not read; migrate it to v${FORMAT_VERSION}`;
}
function parseJourney(raw, name) {
  const json = parseJson(raw);
  if (!json.ok) return json;
  const r = readJourney(json.value, name);
  return r.ok ? accepted(r.value.journey) : r;
}
function readJourney(v, name) {
  if (!isObj(v)) return refused("not a JSON object");
  const why = versionProblem(v.version);
  if (why) return refused(why);
  if (!Array.isArray(v.nodes) || !v.nodes.length) return refused('"nodes" must be a non-empty array');
  if (!Array.isArray(v.steps)) return refused('"steps" must be an array');
  const problems = new Problems();
  const nodes = readNodes(v.nodes, problems);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(v.edges) ? v.edges : []).map((e) => readEdge(e, nodes)).filter(collectProblem(problems));
  const steps = readSteps(v.steps, ids, problems);
  const title = str2(v.title) || str2(v.question) || name;
  const journey = {
    id: str2(v.id) || name,
    question: str2(v.question) || title,
    title,
    summary: str2(v.summary),
    ...optTrimmed("model", v.model),
    ...opt(typeof v.commit === "string" && v.commit, "commit", v.commit),
    ...opt(typeof v.createdAt === "string", "createdAt", v.createdAt),
    ...opt(v.start === true, "start", true),
    nodes,
    edges,
    steps,
    problems: [...problems.all, ...rules(nodes)]
  };
  return accepted({ journey, stepsLeftOut: problems.stepsLeftOut });
}
var collectProblem = (problems) => (x) => {
  if (typeof x !== "string") return true;
  problems.note(x);
  return false;
};
function readNodes(written, problems) {
  const nodes = [];
  const ids = /* @__PURE__ */ new Set();
  for (const x of written) {
    const n = readNode(x, ids);
    if (!collectProblem(problems)(n)) continue;
    ids.add(n.id);
    nodes.push(n);
  }
  dropBadParents(nodes, problems);
  return nodes;
}
function rules(nodes) {
  const out = [];
  for (const n of nodes) {
    if (n.label.length > MAX_NODE_LABEL) out.push(`box "${n.label.slice(0, LABEL_PREVIEW)}…": label longer than ${MAX_NODE_LABEL} characters`);
  }
  const count2 = /* @__PURE__ */ new Map();
  for (const n of nodes) count2.set(n.parent ?? "", (count2.get(n.parent ?? "") ?? 0) + 1);
  for (const [p, c] of count2) {
    if (c <= MAX_BOXES) continue;
    const level = p ? `inside "${nodes.find((n) => n.id === p)?.label ?? p}"` : "the top level";
    out.push(`${level}: ${c} boxes (at most ${MAX_BOXES} keep the map readable)`);
  }
  return out;
}

// cli/pr-tour/journeys.ts
var MAX_JOURNEYS = 50;
var MAX_PICKS = 3;
async function baseJourneys(gh, ctx) {
  const list = await gh.find(contentsPath(ctx.repo, ctx.journeysFolder, ctx.baseSha));
  if (!Array.isArray(list)) return [];
  const files = list.filter((e) => e?.type === "file" && /\.json$/.test(e.name)).map((e) => String(e.name)).sort().slice(0, MAX_JOURNEYS);
  const texts = await Promise.all(files.map((n) => gh.text(contentsPath(ctx.repo, `${ctx.journeysFolder}/${n}`, ctx.baseSha))));
  return files.flatMap((name, i) => {
    const parsed = texts[i] === void 0 ? void 0 : parseJourney(texts[i], name.replace(/\.json$/, ""));
    return parsed?.ok ? [journeyItem(name, parsed.value)] : [];
  });
}
function journeyItem(key, j) {
  return {
    key,
    kind: "journey",
    title: j.title,
    question: j.question,
    summary: j.summary,
    files: j.steps.map((s) => s.file),
    stepTitles: j.steps.map((s) => s.title),
    ranges: j.steps.map((s) => s.range),
    steps: j.steps.length,
    stale: 0,
    isNew: false,
    resume: 0
  };
}
var MIN_SHARE = 0.1;
var MIN_LINES = 50;
function rankJourneys(items, changes, max = MAX_PICKS) {
  const total = changes.reduce((n, c) => n + [...c.weights.values()].reduce((a, b) => a + b, 0), 0);
  const enough = Math.min(MIN_LINES, total * MIN_SHARE);
  return items.map((it, i) => ({ it, i, ...coverage(it, changes) })).filter((c) => c.n > 0 && c.n >= enough).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, max).map(({ it, step }) => ({ title: it.title, step: step + 1, file: it.files[step], range: it.ranges[step] }));
}
function coverage(it, changes) {
  const lines = /* @__PURE__ */ new Map();
  let step = 0, stepBest = 0;
  it.files.forEach((f, i) => {
    const r = it.ranges?.[i];
    if (!r) return;
    let here = 0;
    for (const c of changes) {
      if (c.file !== f) continue;
      for (const [line2, w] of c.weights) {
        if (line2 < r.start || line2 > r.end) continue;
        here += w;
        lines.set(`${f}:${line2}`, w);
      }
    }
    if (here > stepBest) [step, stepBest] = [i, here];
  });
  return { n: [...lines.values()].reduce((a, b) => a + b, 0), step };
}

// cli/pr-tour/version.ts
var VERSION = true ? "0.27.0" : "0.0.0";

// cli/pr-tour/main.ts
var EXIT = { ok: 0, failed: 2 };
var HELP = `pr-tour.mjs ${VERSION}: keeps a "Tour this PR in VS Code" comment and check run on a pull request (Code Notes,
docs/pr-tours.md)

  comment    create or update the comment and the "PR tour" check run (in a GitHub workflow on pull_request_target
             or pull_request; on push, for the pushed branch's open pull request)

Reads GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_API_URL and GITHUB_SERVER_URL (GitHub Enterprise),
PR_TOUR_JOURNEYS_FOLDER (default: journeys), PR_TOUR_ACTION_REF (the badge's ref; default: v${VERSION}) and
PR_TOUR_OPEN_PAGE (the https page the badge links to; default: ${OPEN_PAGE}).
Exit 0: done (a refused check run is a warning); 2: the comment couldn't be updated (one line says why).`;
async function main(argv, env, print) {
  const [cmd] = argv;
  if (cmd === "comment") return comment(env, print);
  print(HELP);
  return cmd === void 0 || cmd === "help" ? EXIT.ok : EXIT.failed;
}
async function comment(env, print) {
  const refused2 = (e) => onApiError(e, (err) => {
    print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${oneLine(err.message)}`);
    return EXIT.failed;
  });
  let r;
  try {
    r = await resolveContext(env);
  } catch (e) {
    return refused2(e);
  }
  if (r.kind === "no-pull") {
    print(`PR tour: no open pull request from ${r.branch}; nothing to update.`);
    return EXIT.ok;
  }
  if (r.kind === "error") {
    print(`✗ PR tour: ${r.why}`);
    return EXIT.failed;
  }
  const gh = github(r.ctx.api, r.ctx.token);
  let parts;
  try {
    parts = await partsFor(gh, r.ctx);
    print(`PR tour comment ${await upsertComment(gh, r.ctx, commentBody(parts))} on #${r.ctx.pr}.`);
  } catch (e) {
    return refused2(e);
  }
  try {
    print(`PR tour check run ${await upsertCheckRun(gh, r.ctx, checkRunText(parts))}.`);
  } catch (e) {
    onApiError(e, (err) => {
      const why = err.status === 403 ? "the workflow needs `checks: write` in its permissions" : oneLine(err.message);
      print(`::warning::PR tour: no check run (${why}); the comment is up to date.`);
    });
  }
  return EXIT.ok;
}
function onApiError(e, handle) {
  if (!(e instanceof ApiError)) throw e;
  return handle(e);
}
async function resolveContext(env) {
  const read = readContext(env, VERSION);
  if (read.kind !== "push") return read;
  const pull = await pullOfPush(github(read.base.api, read.base.token), read.base.repo, read.branch);
  return pull ? contextFromPull(read.base, pull) : { kind: "no-pull", branch: read.branch };
}
var isBranchOf = (repo, branch) => (p) => p?.head?.ref === branch && p?.head?.repo?.full_name === repo;
async function pullOfPush(gh, repo, branch) {
  const owner = repo.split("/")[0];
  const query = new URLSearchParams({ state: "open", head: `${owner}:${branch}`, per_page: "10" });
  const pulls = await gh.find(`/repos/${repo}/pulls?${query}`);
  return Array.isArray(pulls) ? pulls.find(isBranchOf(repo, branch)) : void 0;
}
var oneLine = (s) => s.replace(/\s+/g, " ").trim();
async function partsFor(gh, ctx) {
  const [tour, changes, journeys] = await Promise.all([sharedTour(gh, ctx), pullChanges(gh, ctx), baseJourneys(gh, ctx)]);
  return {
    link: {
      repo: ctx.repo,
      pr: ctx.pr,
      head: ctx.head,
      host: ctx.host,
      ...validOptionals({ branch: ctx.headRef, base: ctx.baseRef, author: ctx.author })
    },
    ref: ctx.actionRef,
    openPage: ctx.openPage,
    tour,
    journeys: changes.size.small ? [] : rankJourneys(journeys, changes.files),
    small: changes.size.small,
    web: ctx.web,
    baseSha: ctx.baseSha
  };
}

// cli/pr-tour/index.ts
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return fs2.realpathSync(process.argv[1]) === fs2.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}
if (isMain()) {
  main(process.argv.slice(2), process.env, (line2) => console.log(line2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.log(`✗ PR tour: ${String(e?.message ?? e).replace(/\s+/g, " ")}`);
      process.exitCode = 2;
    }
  );
}
export {
  ACTION_REF_VAR,
  BADGE_TEXT,
  CHECK_NAME,
  DEFAULT_JOURNEYS_FOLDER,
  EXIT,
  JOURNEYS_VAR,
  MARKER,
  MAX_PICKS,
  MIN_LINES,
  MIN_SHARE,
  NO_TOUR,
  OPEN_PAGE_VAR,
  OPEN_TEXT,
  VERSION,
  actionRef,
  badgeUrl,
  changedLines,
  changedWeights,
  changesOf,
  checkRunText,
  commentBody,
  journeyItem,
  main,
  plain,
  rankJourneys,
  readContext,
  readJson,
  statusLine,
  tourFileFor
};
