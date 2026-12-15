// A `command:` link in text someone else wrote (a tour's step) to a command the Markdown may not run: VS Code would
// draw it as a live link that does nothing. Such links read as their text instead. Pure (unit-tested).

/** A Markdown link to a command: [label](command:id…). */
const COMMAND_LINK = /\[((?:\\.|[^\]\\])*)\]\(\s*<?command:([^\s?)>]+)[^)]*\)/g

/** `md` with every link to a command not in `allowed` turned into its label. */
export function plainCommandLinks(md: string, allowed: readonly string[]): string {
  return md.replace(COMMAND_LINK, (link: string, label: string, id: string) => (allowed.includes(id) ? link : label))
}
