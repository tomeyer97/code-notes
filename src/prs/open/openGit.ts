// git for the steps of opening a pull request that stop the flow when git fails: the extension's runner (gitTry: no
// prompt, its limits) with a failure thrown as a PrFailure (git's words in its detail, for the log; the kind from what
// git said). Never a hook (noHooks): these commands run on a pull request's code. No vscode here.
import { failureOfGit, PrFailure } from '../../core/prFailure'
import { fetchCommit, gitTry, NETWORK_GIT, noHooks, type GitLimits } from '../../platform/git'

/** git's output (trimmed); a failure stops the flow as a PrFailure. */
export async function git(cwd: string, args: string[], limits?: GitLimits): Promise<string> {
  const r = await gitTry(cwd, args, noHooks(limits))
  if (!r.ok) throw new PrFailure(failureOfGit(r.err, r.spawnFailed), `git ${args.join(' ')}: ${r.err}`)
  return r.out
}

/** The commit of `ref` (a full ref name) of `remote`, fetched; a failure stops the flow as a PrFailure. */
export async function fetched(cwd: string, remote: string, ref: string): Promise<string> {
  const r = await fetchCommit(cwd, remote, ref)
  if (!r.ok) throw new PrFailure(failureOfGit(r.err, r.spawnFailed), `git fetch ${remote} ${ref}: ${r.err}`)
  return r.out
}

/** Puts the worktree `wt` at `head`, detached (a whole tree's checkout: NETWORK_GIT's time). */
export async function checkoutDetached(wt: string, head: string): Promise<void> {
  await git(wt, ['checkout', '-q', '--detach', head], NETWORK_GIT)
}
