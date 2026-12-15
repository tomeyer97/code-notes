// Imported for its effect: git on this process's PATH is git itself, found as git finds its own programs (the folder
// `git --exec-path` names, which holds the git binary), ahead of any wrapper script a machine puts first on the PATH.
// The extension runs `git` from the PATH as it is; the tests of `git stash` must reach the real one.
import { execFileSync } from 'child_process'
import * as path from 'path'

const execPath = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim()
if (execPath) process.env.PATH = `${execPath}${path.delimiter}${process.env.PATH ?? ''}`
