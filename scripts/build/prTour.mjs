// The PR tour CLI: cli/pr-tour.mjs, one ES module bundled by esbuild from cli/pr-tour/*.ts (entry index.ts), after
// the CLI type check (cli/tsconfig.json, run by cli.mjs before this step). Committed: action/action.yml runs it from
// the release tag; test/cli/pr-tour-bundle.test.mjs checks it is the build of the sources. The version is
// package.json's, written in (the comment's badge is that tag's).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const BUILT = path.join(root, 'cli/pr-tour.mjs')

const HEADER = `#!/usr/bin/env node
// Code Journeys PR tours: keeps one "Tour this PR in VS Code" comment on a pull request (docs/pr-tours.md). One file,
// Node >= 18, no dependencies; only GitHub API calls (it never checks out or runs the pull request's code).
//
// Generated from cli/pr-tour/*.ts by scripts/build/prTour.mjs (npm run build): edit those, not this file.`

/** The built file's text, and the source files it was built from (relative to the repository). */
export async function buildPrTour() {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
  const r = await esbuild.build({
    entryPoints: [path.join(root, 'cli/pr-tour/index.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    banner: { js: HEADER },
    define: { CODE_NOTES_VERSION: JSON.stringify(version) },
    charset: 'utf8',
    legalComments: 'none',
    write: false,
    metafile: true,
    logLevel: 'warning',
  })
  return { text: r.outputFiles[0].text, inputs: Object.keys(r.metafile.inputs).map((f) => path.relative(root, path.resolve(f))) }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { text, inputs } = await buildPrTour()
  fs.writeFileSync(BUILT, text)
  console.log(`${path.relative(process.cwd(), BUILT)}: built from ${inputs.length} modules`)
}
