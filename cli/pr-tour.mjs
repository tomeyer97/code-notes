#!/usr/bin/env node
// Code Journeys PR tours: keeps one "Tour this PR in VS Code" comment on a pull request (docs/pr-tours.md). One file,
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
var isCommitOrShortSha = (v) => /^[0-9a-f]{7,64}$/.test(v);
var LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\[bot\])?$/;
var HOST = /^[a-z0-9](?:[a-z0-9.-]{0,252})(?::[0-9]{1,5})?$/;
function validRepo(repo) {
  const [owner, name, ...rest] = repo.split("/");
  return !rest.length && OWNER.test(owner ?? "") && NAME.test(name ?? "") && !/^\.+$/.test(name) && name.toLowerCase() !== ".git";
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

// src/core/text.ts
var oneLine = (s) => s.replace(/\s+/g, " ").trim();
var cut = (t, max) => t.length > max ? `${t.slice(0, max - 1)}…` : t;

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
        headers: {
          authorization: `Bearer ${token}`,
          accept,
          "content-type": "application/json",
          "user-agent": "code-notes-pr-tour",
          "x-github-api-version": "2022-11-28"
        }
      });
    } catch (e) {
      throw new ApiError(0, `${method} ${path}: ${e.message}`);
    }
    if (!res.ok && res.status !== 404) {
      throw new ApiError(res.status, `${method} ${path}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    }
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

// src/core/ownFiles.ts
var CHECK_DIR = "understanding";
var NOTES_DIR = ".code-notes";
var SHARED_TOURS_DIR = `${NOTES_DIR}/tours`;
var CHECK_SKILL_DIR = ".claude/skills/understanding-check";
var OWN_FOLDERS = [CHECK_DIR, NOTES_DIR, CHECK_SKILL_DIR];
var OWN_FILES = [".gitattributes", ".ignore"];
var OWN_CLI_NAME = "understanding.mjs";
function slugOf(branch) {
  return String(branch).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-.]+|[-.]+$/g, "") || "branch";
}
var checkFileOf = (branch) => `${CHECK_DIR}/${slugOf(branch)}.json`;
var sharedTourOf = (branch) => `${SHARED_TOURS_DIR}/${slugOf(branch)}.json`;
function isOwnFile(file) {
  return OWN_FOLDERS.some((d) => file.startsWith(`${d}/`)) || OWN_FILES.includes(file) || file === OWN_CLI_NAME || file.endsWith(`/${OWN_CLI_NAME}`);
}
var movesTour = (files) => !files.length || files.some((f) => !isOwnFile(f));
var OWN_EXCLUDES = [
  ...[...OWN_FOLDERS, ...OWN_FILES].map((p) => `:(exclude)${p}`),
  `:(exclude,glob)**/${OWN_CLI_NAME}`
];

// src/core/tourCredit.ts
var cleanName = (n) => oneLine(n.replace(/@/g, "")).slice(0, 100);
var cleaned = (n) => (n ? cleanName(n) : "") || void 0;
async function tourCredit(tour, author, nameOf2) {
  const shared = cleaned(tour.sharedBy);
  if (shared) return shared;
  if (!author) return void 0;
  return cleaned(await nameOf2(author)) ?? cleaned(author);
}
var tourBy = (name) => name ? `Tour by ${name}` : "Tour";
function sharedByOf(tour) {
  const by = tour?.pr?.sharedBy;
  return typeof by === "string" ? cleaned(by) : void 0;
}

// src/core/prTour.ts
var GENERATED_TOURS = `${SHARED_TOURS_DIR}/** linguist-generated=true`;
function readPrRef(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return '"pr" must be { "host", "repo", "number", "head" }';
  const p = v;
  if (typeof p.host !== "string" || !validLinkValue("host", p.host)) return '"pr.host" must be a host name (github.com)';
  if (typeof p.repo !== "string" || !validRepo(p.repo)) return '"pr.repo" must be owner/name';
  if (!Number.isInteger(p.number) || p.number < 1) return `"pr.number" must be the pull request's number`;
  if (typeof p.head !== "string" || !isCommitSha(p.head)) return '"pr.head" must be a full commit sha';
  return { host: p.host, repo: p.repo, number: p.number, head: p.head };
}
function readPrTour(v) {
  const problem = tourProblem(v);
  if (problem) return { ok: false, ...problem };
  const pr = readPrRef(v.pr);
  return typeof pr === "string" ? { ok: false, kind: "broken", why: pr } : { ok: true, tour: v, pr };
}
var NEEDS_NEWER = "needs a newer Code Journeys";
function tourProblem(v) {
  const read = readJourney(v, "tour");
  if (!read.ok) {
    const version = v?.version;
    const newer = typeof version === "number" && version > FORMAT_VERSION;
    return newer ? { kind: "newer", why: read.why, version } : { kind: "broken", why: read.why };
  }
  if (read.value.stepsLeftOut.length) return { kind: "broken", why: read.value.stepsLeftOut[0] };
  return read.value.journey.steps.length ? void 0 : { kind: "broken", why: "the tour has no steps" };
}

// src/core/prTourRecipe.ts
var ADD_PR_TOURS = "Add PR Tours to This Repo";
var UPDATE_WORKFLOW = "Update";
var releaseTag = (version) => `v${version}`;

// src/core/tourByline.ts
function behindText(b) {
  if (!b) return "";
  if (b.rewritten) return "written before a force-push";
  if (b.unknown) return "written for an earlier commit";
  return b.count ? `${b.count} commit${b.count === 1 ? "" : "s"} behind` : "";
}

// src/core/githubJson.ts
var str3 = (v) => typeof v === "string" && v.trim() ? v.trim() : void 0;
var profileName = (json) => str3(json?.name);
var sameRepo = (a, b) => a.toLowerCase() === b.toLowerCase();
function forkOf(p, base = str3(p.base?.repo?.full_name)) {
  if (!p.head || !("repo" in p.head) || !base) return void 0;
  const head = p.head.repo === null ? void 0 : str3(p.head.repo?.full_name);
  return head === void 0 ? true : !sameRepo(head, base);
}

// src/core/json/spans.ts
function lineCol(raw, offset) {
  let line2 = 0, last = -1;
  for (let k = 0; k < offset && k < raw.length; k++) if (raw[k] === "\n") {
    line2++;
    last = k;
  }
  return { line: line2, col: offset - last - 1 };
}

// src/core/json/parseError.ts
var POSITION = /\bposition (\d+)/;
var LINE_COL = /\bline (\d+) column (\d+)/;
function jsonErrorPlace(message) {
  const pos = POSITION.exec(message);
  const lc = LINE_COL.exec(message);
  return {
    ...pos ? { offset: Number(pos[1]) } : {},
    ...lc ? { line: Number(lc[1]), col: Number(lc[2]) } : {}
  };
}
function jsonErrorLineCol(message, text) {
  const at = jsonErrorPlace(message);
  if (at.line !== void 0 && at.col !== void 0) return { line: at.line, col: at.col };
  if (at.offset === void 0 || typeof text !== "string") return void 0;
  const { line: line2, col } = lineCol(text, Math.min(at.offset, text.length));
  return { line: line2 + 1, col: col + 1 };
}
var jsonErrorLine = (text, e) => jsonErrorLineCol(e instanceof Error ? e.message : "", text)?.line;
function readJsonText(text) {
  try {
    return { ok: true, json: JSON.parse(text) };
  } catch (e) {
    const line2 = jsonErrorLine(text, e);
    return { ok: false, why: line2 ? `not valid JSON (line ${line2})` : "not valid JSON", ...line2 ? { line: line2 } : {}, error: e };
  }
}

// src/core/prTourLookup.ts
var passedOver = (source, file, p, line2) => ({ source, file, why: p.why, kind: p.kind, ...line2 ? { line: line2 } : {}, ...p.version ? { version: p.version } : {} });
function checkFileTour(text, file) {
  const r = readJsonText(text);
  if (!r.ok) return passedOver("check", file, { kind: "broken", why: r.why }, r.line);
  const check = r.json;
  const journey = check?.journey;
  if (journey === void 0 || journey === null) return void 0;
  const p = tourProblem(journey);
  if (p) return passedOver("check", file, p);
  const commit = typeof check?.head === "string" && isCommitOrShortSha(check.head) ? check.head : void 0;
  return { source: "check", file, tour: journey, ...commit ? { commit } : {} };
}
function prTourFile(text, file, source, of) {
  const r = readJsonText(text);
  if (!r.ok) return passedOver(source, file, { kind: "broken", why: r.why }, r.line);
  const t = readPrTour(r.json);
  if (!t.ok) return passedOver(source, file, t);
  if (t.pr.repo.toLowerCase() !== of.repo.toLowerCase() || t.pr.number !== of.number) {
    return { source, file, why: `it is the tour of #${t.pr.number} of ${t.pr.repo}`, kind: "other" };
  }
  const sharedBy = sharedByOf(t.tour);
  return { source, file, tour: t.tour, pr: t.pr, ...sharedBy ? { sharedBy } : {} };
}
var BRANCH_PLACES = [
  { file: checkFileOf, seen: (text, file) => checkFileTour(text, file) },
  { file: sharedTourOf, seen: (text, file, of) => prTourFile(text, file, "shared", of) }
];
async function branchTours(read, branch, of) {
  const out = { all: [], passedOver: [] };
  for (const place of BRANCH_PLACES) add(out, await seenAt(read, place.file(branch), (text, file) => place.seen(text, file, of)));
  return out;
}
async function seenAt(read, file, seen) {
  const text = await read(file);
  return text === void 0 ? void 0 : seen(text, file);
}
function add(t, seen) {
  if (!seen) return;
  if ("tour" in seen) t.all.push(seen);
  else t.passedOver.push(seen);
}
var writtenFor = (t) => t.pr?.head ?? t.commit;
var stepCount = (t) => Array.isArray(t.tour.steps) ? t.tour.steps.length : 0;

// cli/pr-tour/tour.ts
var isProblem = (t) => !!t && "why" in t;
async function sharedTour(gh, ctx) {
  const read = (file) => gh.text(contentsPath(ctx.repo, file, ctx.head));
  const tours = await branchTours(read, ctx.headRef, { repo: ctx.repo, number: ctx.pr });
  const found = tours.all[0];
  if (!found) return tours.passedOver.find((p) => p.kind !== "other");
  const by = await tourCredit(found, ctx.author, (login) => nameOf(gh, login));
  const behind = await behindBy(gh, ctx, writtenFor(found));
  return { steps: stepCount(found), ...by ? { by } : {}, ...behind ? { behind } : {} };
}
async function nameOf(gh, login) {
  if (!login) return void 0;
  try {
    return profileName(await gh.find(`/users/${encodeURIComponent(login)}`));
  } catch {
    return void 0;
  }
}
var MAX_COMMITS_READ = 20;
var COMPARE_FILES_CAP = 300;
var commitsBehind = (count2) => ({ count: count2, rewritten: false });
var filenames = (files) => files.map((f) => String(f?.filename));
async function behindBy(gh, ctx, commit) {
  if (!commit || ctx.head.startsWith(commit)) return void 0;
  const cmp = await gh.find(`/repos/${ctx.repo}/compare/${commit}...${ctx.head}`);
  if (!cmp) return { count: 0, rewritten: false, unknown: true };
  if (cmp.status === "diverged" || cmp.status === "behind") return { count: 0, rewritten: true };
  const ahead = cmp.ahead_by;
  if (typeof ahead !== "number" || ahead < 1) return void 0;
  const files = Array.isArray(cmp.files) && cmp.files.length < COMPARE_FILES_CAP ? filenames(cmp.files) : void 0;
  if (files?.every(isOwnFile)) return void 0;
  const commits = Array.isArray(cmp.commits) ? cmp.commits : [];
  if (commits.length !== ahead || ahead > MAX_COMMITS_READ) return commitsBehind(ahead);
  let n = 0;
  for (const c of commits) {
    const changed = (await gh.find(`/repos/${ctx.repo}/commits/${c?.sha}`))?.files;
    if (!Array.isArray(changed) || movesTour(filenames(changed))) n++;
  }
  return n ? commitsBehind(n) : void 0;
}

// cli/pr-tour/body.ts
var MARKER = "<!-- code-notes-pr-tour -->";
var BADGE_TEXT = "Tour this PR in VS Code";
var OPEN_TEXT = "Open in VS Code";
var OUTDATED_WORKFLOW = `Workflow out of date (runs on every push): in VS Code, run ${ADD_PR_TOURS}, then ${UPDATE_WORKFLOW}.`;
var NO_TOUR = "Opens this PR in VS Code · no tour yet";
var badgeUrl = (ref) => `https://raw.githubusercontent.com/${REPO}/${ref}/action/tour-badge.svg?sanitize=true`;
function commentBody(p) {
  const lines = [...p.small ? smallLines(p) : tourLines(p), ...p.outdatedWorkflow ? [`<sub>${OUTDATED_WORKFLOW}</sub>`] : []];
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
function statusLine(tour) {
  if (!tour) return NO_TOUR;
  if (isProblem(tour)) return problemLine(tour);
  const parts = [tourBy(tour.by && escaped(tour.by)), count(tour.steps, "step"), behindText(tour.behind)];
  return parts.filter(Boolean).join(" · ");
}
function problemLine(t) {
  if (t.kind === "newer") return `The tour in \`${t.file}\` is format v${t.version}: it ${NEEDS_NEWER}`;
  return `The tour in \`${t.file}\`${t.line ? ` (line ${t.line})` : ""} can't be read: fix or delete it`;
}
var count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function journeyLink(p, j) {
  const file = j.file.split("/").map(encodeURIComponent).join("/");
  const lines = j.range.end > j.range.start ? `L${j.range.start}-L${j.range.end}` : `L${j.range.start}`;
  return `[${plain(j.title)}](${p.web}/${p.link.repo}/blob/${p.baseSha}/${file}#${lines}) step ${j.step}`;
}
var escaped = (text) => text.replace(/[\\`*_{}[\]()<>#+!|~@]/g, (c) => `\\${c}`);
var plain = (title, max = 80) => escaped(cut(oneLine(title), max));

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
function changesOf(all) {
  const pull = all.filter((f) => !isOwnFile(f.filename));
  const files = [];
  for (const f of pull) {
    const patch = f.patch;
    const tooBig = typeof patch !== "string";
    if (f.status === "added" || tooBig) continue;
    const weights = changedWeights(patch);
    if (!weights.size) continue;
    files.push({ file: f.previous_filename ?? f.filename, spans: spansOf(weights), weights });
  }
  const sizes = pull.map((f) => ({
    path: f.filename,
    added: Number(f.additions) || 0,
    removed: Number(f.deletions) || 0
  }));
  const size = changeSize(sizes);
  const total = sizes.reduce((n, f) => n + f.added + f.removed, 0);
  return { files, total, size };
}
function changedWeights(patch) {
  const weights = /* @__PURE__ */ new Map();
  const add2 = (line2) => weights.set(line2, (weights.get(line2) ?? 0) + 1);
  for (const hunk of hunksOf(patch)) {
    let old = hunk.oldStart + (hunk.oldCount === 0 ? 1 : 0);
    for (const line2 of hunk.lines) {
      if (line2.startsWith("-")) add2(old++);
      else if (line2.startsWith("+")) add2(Math.max(1, old - 1));
      else if (line2.startsWith(" ")) old++;
    }
  }
  return weights;
}
var spansOf = (weights) => toRanges([...weights.keys()].sort((a, b) => a - b));
function toRanges(sorted) {
  const ranges = [];
  for (const n of sorted) {
    const last = ranges.at(-1);
    if (last && n <= last.end + 1) last.end = Math.max(last.end, n);
    else ranges.push({ start: n, end: n });
  }
  return ranges;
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
var actionVars = (version) => [
  { name: JOURNEYS_VAR, what: "the journeys folder", fallback: DEFAULT_JOURNEYS_FOLDER },
  { name: ACTION_REF_VAR, what: "the badge's ref", fallback: releaseTag(version) },
  { name: OPEN_PAGE_VAR, what: "the https page the badge links to", fallback: OPEN_PAGE }
];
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
  if ("branch" in ev) return { kind: "push", branch: ev.branch, base };
  return contextFromPull(ranOnPlainPush(ev) ? { ...base, outdatedWorkflow: true } : base, ev.pull);
}
var ranOnPlainPush = (ev) => ev.action === "synchronize";
function contextFromPull(base, pull) {
  const part = pullPart(pull);
  return typeof part === "string" ? fail(part) : { kind: "pr", ctx: { ...base, ...part } };
}
function actionRef(env, version) {
  const ref = (env[ACTION_REF_VAR] || env.GITHUB_ACTION_REF || "").replace(/^refs\/(?:heads|tags)\//, "");
  return REF.test(ref) ? ref : releaseTag(version);
}
function readEvent(file) {
  if (!file) return "GITHUB_EVENT_PATH is not set: run it in a GitHub workflow";
  let ev;
  try {
    ev = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return `can't read the event file: ${e.message}`;
  }
  if (ev?.pull_request) return { pull: ev.pull_request, ...typeof ev.action === "string" ? { action: ev.action } : {} };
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
async function resolveContext(env, version) {
  const read = readContext(env, version);
  if (read.kind !== "push") return read;
  const pull = await pullOfPush(github(read.base.api, read.base.token), read.base.repo, read.branch);
  return pull ? contextFromPull(read.base, pull) : { kind: "no-pull", branch: read.branch };
}
var isBranchOf = (repo, branch) => (p) => !!p && p.head?.ref === branch && forkOf(p, repo) === false;
async function pullOfPush(gh, repo, branch) {
  const owner = repo.split("/")[0];
  const query = new URLSearchParams({ state: "open", head: `${owner}:${branch}`, per_page: "10" });
  const pulls = await gh.find(`/repos/${repo}/pulls?${query}`);
  return Array.isArray(pulls) ? pulls.find(isBranchOf(repo, branch)) : void 0;
}

// cli/pr-tour/journeys.ts
var MAX_JOURNEYS = 50;
var MAX_PICKS = 3;
async function baseJourneys(gh, ctx) {
  const list = await gh.find(contentsPath(ctx.repo, ctx.journeysFolder, ctx.baseSha));
  if (!Array.isArray(list)) return [];
  const names = list.filter((e) => e?.type === "file" && /\.json$/.test(e.name)).map((e) => String(e.name)).sort().slice(0, MAX_JOURNEYS);
  const read = (name) => gh.text(contentsPath(ctx.repo, `${ctx.journeysFolder}/${name}`, ctx.baseSha));
  const texts = await Promise.all(names.map(read));
  return names.flatMap((name, i) => {
    const text = texts[i];
    const parsed = text === void 0 ? void 0 : parseJourney(text, name.replace(/\.json$/, ""));
    return parsed?.ok ? [journeySteps(parsed.value)] : [];
  });
}
var journeySteps = (j) => ({
  title: j.title,
  steps: j.steps.map((s) => ({ file: s.file, start: s.range.start, end: s.range.end }))
});
var MIN_SHARE = 0.2;
var MIN_LINES = 50;
var sum = (xs) => [...xs].reduce((a, b) => a + b, 0);
var baseTotal = (changes) => sum(changes.map((change) => sum(change.weights.values())));
function rankJourneys(journeys, changes, total = baseTotal(changes), max = MAX_PICKS) {
  const enough = Math.min(MIN_LINES, total * MIN_SHARE);
  return journeys.map((journey, order) => ({ journey, order, ...coverage(journey, changes) })).filter((c) => c.lines > 0 && c.lines >= enough).sort((a, b) => b.lines - a.lines || a.order - b.order).slice(0, max).map(({ journey, step }) => {
    const { file, start, end } = journey.steps[step];
    return { title: journey.title, step: step + 1, file, range: { start, end } };
  });
}
function linesByFile(changes) {
  const out = /* @__PURE__ */ new Map();
  for (const c of changes) out.set(c.file, [...out.get(c.file) ?? [], ...c.weights]);
  return out;
}
function coverage(journey, changes) {
  const byFile = linesByFile(changes);
  const distinct = /* @__PURE__ */ new Map();
  let best = { step: 0, lines: 0 };
  for (const [step, place] of journey.steps.entries()) {
    let perStep = 0;
    for (const [line2, weight] of byFile.get(place.file) ?? []) {
      if (line2 < place.start || line2 > place.end) continue;
      perStep += weight;
      distinct.set(`${place.file}:${line2}`, weight);
    }
    if (perStep > best.lines) best = { step, lines: perStep };
  }
  return { lines: sum(distinct.values()), step: best.step };
}

// cli/pr-tour/version.ts
var VERSION = true ? "0.28.0" : "0.0.0";

// cli/pr-tour/main.ts
var EXIT = { ok: 0, failed: 2 };
var varsText = () => actionVars(VERSION).map((v) => `${v.name} (${v.what}; default: ${v.fallback})`).join(",\n");
var HELP = `pr-tour.mjs ${VERSION}: keeps a "Tour this PR in VS Code" comment on a pull request (Code Journeys,
docs/pr-tours.md)

  comment    create or update the comment (in a GitHub workflow on pull_request_target or pull_request; on push, for
             the pushed branch's open pull request)

Reads GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_API_URL and GITHUB_SERVER_URL (GitHub Enterprise),
and what the action sets:
${varsText()}.
Exit 0: done; 2: the comment couldn't be updated (one line says why).`;
async function main(argv, env, print) {
  const [cmd] = argv;
  if (cmd === "comment") return comment(env, print).catch((e) => refused2(e, print));
  print(HELP);
  return cmd === void 0 || cmd === "help" ? EXIT.ok : EXIT.failed;
}
async function comment(env, print) {
  const r = await resolveContext(env, VERSION);
  if (r.kind === "no-pull") {
    print(`PR tour: no open pull request from ${r.branch}; nothing to update.`);
    return EXIT.ok;
  }
  if (r.kind === "error") {
    print(`✗ PR tour: ${r.why}`);
    return EXIT.failed;
  }
  const gh = github(r.ctx.api, r.ctx.token);
  const body = commentBody(await partsFor(gh, r.ctx));
  if (r.ctx.outdatedWorkflow) print(`::warning title=PR tour::${OUTDATED_WORKFLOW}`);
  print(`PR tour comment ${await upsertComment(gh, r.ctx, body)} on #${r.ctx.pr}.`);
  return EXIT.ok;
}
function refused2(e, print) {
  if (!(e instanceof ApiError)) throw e;
  print(`✗ PR tour: GitHub refused a call, the comment is unchanged: ${oneLine(e.message)}`);
  return EXIT.failed;
}
async function partsFor(gh, ctx) {
  const changed = pullChanges(gh, ctx);
  const picks = changed.then(async (c) => c.size.small ? [] : rankJourneys(await baseJourneys(gh, ctx), c.files, c.total));
  const [tour, changes, journeys] = await Promise.all([sharedTour(gh, ctx), changed, picks]);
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
    journeys,
    small: changes.size.small,
    web: ctx.web,
    baseSha: ctx.baseSha,
    ...ctx.outdatedWorkflow ? { outdatedWorkflow: true } : {}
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
  EXIT,
  MARKER,
  VERSION,
  main
};
