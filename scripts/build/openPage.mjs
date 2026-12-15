// The open page's script: docs/open/open.js, one classic script bundled by esbuild from web/open/page.ts and the
// module it imports, src/core/prLink.ts (the extension's own link rules: the page checks the fragment with them), after
// a type check (web/tsconfig.json). Committed: GitHub Pages serves docs/ as it is in the repository;
// test/cli/open-page.test.mjs checks it is the build of the sources. Not minified, so anyone can read what it does.
// package.json's version is written in (the version the page asks to update to).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const BUILT = path.join(root, 'docs/open/open.js')

const HEADER = `// Code Journeys: the page a pull request's "Tour this PR in VS Code" badge opens (docs/pr-tours.md, part 2).
// Generated from web/open/page.ts and src/core/prLink.ts by scripts/build/openPage.mjs (npm run build): edit those.`

/** The built file's text, and the source files it was built from (relative to the repository). */
export async function buildOpenPage() {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
  const r = await esbuild.build({
    entryPoints: [path.join(root, 'web/open/page.ts')],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    banner: { js: HEADER },
    // The version the page asks to update to: this one's (a release bump moves it).
    define: { CODE_NOTES_VERSION: JSON.stringify(version) },
    charset: 'utf8',
    legalComments: 'none',
    write: false,
    metafile: true,
    logLevel: 'warning',
  })
  const inputs = Object.keys(r.metafile.inputs).map((f) => path.relative(root, path.resolve(f)))
  return { text: r.outputFiles[0].text, inputs }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  const args = [tsc, '-p', path.join(root, 'web/tsconfig.json')]
  const check = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (check.status !== 0) process.exit(check.status ?? 1)
  const { text, inputs } = await buildOpenPage()
  fs.writeFileSync(BUILT, text)
  console.log(`${path.relative(process.cwd(), BUILT)}: built from ${inputs.length} modules`)
}
