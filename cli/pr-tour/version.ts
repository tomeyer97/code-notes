// The extension's version (package.json), written in by the build (scripts/build/prTour.mjs, esbuild's `define`): the
// comment shows the badge of the same release tag the action runs from. A module loaded without the build (a unit
// test of one module) gets 0.0.0.
declare const CODE_NOTES_VERSION: string

export const VERSION: string = typeof CODE_NOTES_VERSION === 'string' ? CODE_NOTES_VERSION : '0.0.0'
