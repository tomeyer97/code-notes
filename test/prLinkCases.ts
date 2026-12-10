// Pull request link queries, good and bad, for the parity of the open page (docs/open/) with the extension: its
// fragment must be read exactly as the extension reads the link. test/prLink.test.ts runs them through
// parsePrFragment and parsePrLink; test/open-page/check.mjs opens the page with each in the browser.

const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'

/**
 * Queries good and bad: the open page's fragment must be read exactly as the extension reads the link (both checks run them).
 */
export const PARITY_CASES = [
  `repo=o/r&pr=7&head=${SHA}`, `repo=o%2Fr&pr=7&head=${SHA}&branch=feat%2Fx&base=main&author=ada&host=git.example.com`,
  `repo=o/r&pr=7&head=${SHA}&branch=&author=`, `repo=o/r&pr=1&head=${'a'.repeat(64)}&author=github-actions%5Bbot%5D&host=GitHub.com`,
  `repo=o/r&pr=1&head=${SHA}&url=vscode%3A%2F%2Fx`, `pr=1&head=${SHA}`, `repo=o&pr=1&head=${SHA}`, `repo=o/..&pr=1&head=${SHA}`,
  `repo=-o/r&pr=1&head=${SHA}`, `repo=o/r&pr=0&head=${SHA}`, `repo=o/r&pr=01&head=${SHA}`, `repo=o/r&pr=&head=${SHA}`,
  `repo=o/r&pr=1&head=HEAD`, `repo=o/r&pr=1&head=${SHA.toUpperCase()}`, 'repo=o/r&pr=1', `repo=o/r&pr=1&head=${SHA}&branch=-x`,
  `repo=o/r&pr=1&head=${SHA}&branch=a..b`, `repo=o/r&pr=1&head=${SHA}&author=a%20b`, `repo=o/r&pr=1&head=${SHA}&host=evil.com/x`,
  `repo=o/r&pr=1&head=${SHA}&host=javascript:x`, '%%%&&&===', '', 'url=https%3A%2F%2Fevil.example.com',
]

