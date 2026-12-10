// Code Journeys: the page a pull request's "Tour this PR in VS Code" badge opens (docs/pr-tours.md, part 2).
// Generated from web/open/page.ts and src/core/prLink.ts by scripts/build/openPage.mjs (npm run build): edit those.
"use strict";
(() => {
  // src/core/prLink.ts
  var PR_LINK_OPTIONAL = ["branch", "base", "author"];
  var PR_LINK_PARAMS = ["repo", "pr", "head", ...PR_LINK_OPTIONAL, "host"];
  var DEFAULT_HOST = "github.com";
  var LINK_AUTHORITY = "tomeyer97.code-notes";
  var REPO = "tomeyer97/code-notes";
  var ACTION = `${REPO}/action`;
  var OPEN_PAGE = `https://${REPO.replace("/", ".github.io/")}/open/`;
  var OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
  var NAME = /^[A-Za-z0-9._-]{1,100}$/;
  var PR_NUMBER = /^[1-9][0-9]{0,8}$/;
  var SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  var isCommitSha = (v) => SHA.test(v);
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
  var REQUIRED = ["repo", "pr", "head"];
  function parsePrLink(query) {
    const p = new URLSearchParams(query);
    const got = {};
    for (const k of PR_LINK_PARAMS) {
      const raw = p.get(k);
      if (raw === null || raw === "" && !REQUIRED.includes(k)) continue;
      const v = k === "host" ? raw.toLowerCase() : raw;
      if (!CHECKS[k](v)) return { ok: false, error: { param: k, reason: raw === "" ? "missing" : "invalid" } };
      got[k] = v;
    }
    const missing = REQUIRED.find((k) => got[k] === void 0);
    if (missing) return { ok: false, error: { param: missing, reason: "missing" } };
    const link = { repo: got.repo, pr: Number(got.pr), head: got.head, host: got.host ?? DEFAULT_HOST };
    for (const k of PR_LINK_OPTIONAL) if (got[k]) link[k] = got[k];
    return { ok: true, link };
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
  var prLinkUri = (l) => `vscode://${LINK_AUTHORITY}/pr?${prLinkQuery(l)}`;
  var parsePrFragment = (hash) => parsePrLink(hash.replace(/^#/, ""));
  var namesHost = (l) => l.host !== DEFAULT_HOST;
  var repoLabel = (l) => namesHost(l) ? `${l.host}/${l.repo}` : l.repo;
  var prLabel = (l) => `#${l.pr} of ${repoLabel(l)}`;
  var prWebUrl = (l) => `https://${l.host}/${l.repo}/pull/${l.pr}`;
  var brokenLinkReason = (e) => `its "${e.param}" is ${e.reason}`;

  // web/open/page.ts
  var HELP_AFTER_MS = 2e3;
  var MIN_VERSION = (true ? "0.27.0" : "").split(".").slice(0, 2).join(".");
  var el = (id) => document.getElementById(id);
  function broken(e) {
    const why = brokenLinkReason(e);
    document.title = "Broken link · Code Journeys";
    el("title").textContent = "This link can't be opened";
    el("why").textContent = `${why[0].toUpperCase()}${why.slice(1)}. Use the link in the pull request again.`;
    el("why").hidden = false;
  }
  function setBreakable(node, text) {
    node.textContent = "";
    text.split("/").forEach((part, i) => {
      if (i) node.append("/", document.createElement("wbr"));
      node.append(part);
    });
  }
  function linkBack(l) {
    const back = el("back");
    back.href = prWebUrl(l);
    back.textContent = `‹ Back to PR #${l.pr}${namesHost(l) ? ` on ${l.host}` : ""}`;
    back.hidden = false;
    el("github").href = prWebUrl(l);
    el("elsewhere").hidden = false;
  }
  function opening(l) {
    setBreakable(el("title"), `Opening pull request ${prLabel(l)} in VS Code…`);
    el("wait").hidden = false;
  }
  function done(l) {
    setBreakable(el("title"), `Opened pull request ${prLabel(l)} in VS Code`);
    el("wait").hidden = true;
    el("done").hidden = false;
  }
  function allow() {
    el("wait").hidden = true;
    el("allow").hidden = false;
  }
  function help() {
    for (const id of ["wait", "done", "allow"]) el(id).hidden = true;
    el("help").hidden = false;
  }
  function noVsCode(l) {
    setBreakable(el("title"), `Pull request ${prLabel(l)} opens in VS Code on a computer`);
    el("back").classList.add("lead");
    el("elsewhere").hidden = true;
  }
  var mobile = () => navigator.userAgentData?.mobile === true || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  function watchFocus(decide) {
    let left = false, back = false;
    window.addEventListener("blur", () => {
      left = true;
      back = false;
    });
    window.addEventListener("focus", () => {
      if (left) back = true;
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        left = true;
        back = false;
      }
    });
    const now = () => !left ? "here" : back ? "back" : "away";
    setTimeout(() => {
      if (left || document.hasFocus()) return decide(now());
      window.addEventListener("focus", () => decide("here"), { once: true });
    }, HELP_AFTER_MS);
  }
  function open() {
    const r = parsePrFragment(location.hash);
    if (!r.ok) return broken(r.error);
    const l = r.link;
    const go = () => {
      location.href = prLinkUri(l);
    };
    linkBack(l);
    if (mobile()) return noVsCode(l);
    if (MIN_VERSION) el("version").textContent = MIN_VERSION;
    opening(l);
    el("again").addEventListener("click", go);
    for (const id of ["notopened", "notallowed"]) el(id).addEventListener("click", help);
    go();
    watchFocus((f) => f === "away" ? done(l) : f === "back" ? allow() : help());
  }
  open();
  window.addEventListener("hashchange", () => location.reload());
})();
