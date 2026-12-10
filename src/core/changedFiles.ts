// A change's files as a short list for the reader: grouped by their top folder, a few names, then "… N more". No
// vscode here (unit-tested).

/** One top folder ('' for files at the root), the names of its files shown, and each one's whole path (to open it). */
export interface FileGroup { folder: string; names: string[]; paths: string[] }

/** The groups to show and how many files are left out. */
export interface ChangedFiles { groups: FileGroup[]; more: number; total: number }

/** How many file names the list shows at most. */
export const MAX_NAMES = 6

/**
 * `paths` (repository-relative, `/`-separated) by top folder, the folder with the most files first (then by name);
 * at most `max` names in all, each the path below its top folder; the rest counted in `more`.
 */
export function groupChangedFiles(paths: readonly string[], max = MAX_NAMES): ChangedFiles {
  const byFolder = new Map<string, string[]>()
  for (const p of [...new Set(paths)].sort()) {
    const cut = p.indexOf('/')
    const folder = cut < 0 ? '' : p.slice(0, cut)
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), cut < 0 ? p : p.slice(cut + 1)])
  }
  const ordered = [...byFolder].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  const groups: FileGroup[] = []
  let left = max
  for (const [folder, names] of ordered) {
    if (left <= 0) break
    const shown = names.slice(0, left)
    groups.push({ folder, names: shown, paths: shown.map((n) => (folder ? `${folder}/${n}` : n)) })
    left -= Math.min(left, names.length)
  }
  const total = [...byFolder.values()].reduce((n, xs) => n + xs.length, 0)
  return { groups, more: total - Math.min(total, max), total }
}

/** The "… N more" line, '' when nothing is left out. */
export const moreLine = (more: number) => (more > 0 ? `… ${more} more` : '')
