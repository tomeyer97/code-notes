// git push's error output read as why the push was refused, as the person can act on it: the branch moved on, or
// they may not push to it. No vscode here (unit-tested).

/** Why a push was refused, as the person can act on it. */
export type PushRefusal = 'behind' | 'denied' | 'other'

/** git push's words when the branch has commits the push hasn't. */
const BEHIND = [
  /\[rejected\]/i, //            ! [rejected]        HEAD -> feat/x (fetch first)
  /non-fast-forward/i, //        ! [rejected]        HEAD -> feat/x (non-fast-forward)
  /fetch first/i, //             ! [rejected]        HEAD -> feat/x (fetch first)
  /\(stale info\)/i, //          ! [rejected]        HEAD -> feat/x (stale info)
]

/** git push's (or the server's) words when the person may not push to the branch. */
const DENIED = [
  /permission/i, //              remote: Permission to octo/shop.git denied to ann.
  /denied/i, //                  ERROR: Permission to octo/shop.git denied to deploy key
  /\b403\b/, //                  The requested URL returned error: 403
  /not allowed/i, //             remote: error: … You're not allowed to push code to protected branches on this project.
  /protected branch/i, //        remote: error: GH006: Protected branch update failed for refs/heads/main.
  /authentication failed/i, //   fatal: Authentication failed for 'https://github.com/octo/shop.git/'
  /could not read username/i, // fatal: could not read Username for 'https://github.com': terminal prompts disabled
]

/** git push's error output read as a refusal. */
export function pushRefusal(err: string): PushRefusal {
  if (BEHIND.some((p) => p.test(err))) return 'behind'
  if (DENIED.some((p) => p.test(err))) return 'denied'
  return 'other'
}
