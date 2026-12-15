// Where a link to a file may lead: into one of the workspace's own folders, never out of it. Links in text others
// wrote (a pull request's tour, a note's thread) carry the folder and the path as arguments; a folder that is not one
// of the workspace's (a home folder's settings) or a path that climbs out ("..", absolute) is refused. Pure
// (unit-tested).

/** `file` (a path relative to its folder) stays inside it: not absolute, no drive, no ".." step. */
export function staysInside(file: string): boolean {
  if (!file || /^[\\/]/.test(file) || /^[A-Za-z]:/.test(file) || file.includes('\0')) return false
  return !file.split(/[\\/]/).some((part) => part === '..')
}

/** A link to `file` in the folder `folderUri` may be opened: the folder is one of `folders` (URIs, as strings, the
 *  same way written) and the path stays inside it. */
export const linkInFolders = (folders: readonly string[], folderUri: string, file: string): boolean =>
  folders.includes(folderUri) && staysInside(file)
