// git for the steps of opening a pull request that stop the flow when git fails: the extension's runner (gitTry: no
// prompt, its limits) with a failure thrown as a PrFailure (git's words in its detail, for the log; the kind from what
// git said). No vscode here.
import { failureOfGit, PrFailure } from '../../core/prFailure'
import { gitTry, type GitLimits } from '../../platform/git'

/** git's output (trimmed); a failure stops the flow as a PrFailure. */
export async function git(cwd: string, args: string[], limits?: GitLimits): Promise<string> {
  const r = await gitTry(cwd, args, limits)
  if (!r.ok) throw new PrFailure(failureOfGit(r.err, r.spawnFailed), `git ${args.join(' ')}: ${r.err}`)
  return r.out
}
