// The tour Claude wrote into the staging folder, judged as `questions.mjs tour-finish` judges a check's tour: every
// PROBLEM of `journey.py check` counts except its step count (6-14 is for a journey of the repository); the count is
// the change's own. No vscode here (unit-tested).

/** journey.py check's PROBLEM lines that count for a tour. */
export function tourCheckProblems(out: string): string[] {
  return out.split('\n').filter((l) => /^PROBLEM:/.test(l) && !/^PROBLEM: \d+ steps \(want \d+-\d+/.test(l))
}

/** Why `n` steps is the wrong length for a tour of `lo`-`hi` steps; undefined when it is right. */
export function stepCountProblem(n: number, [lo, hi]: [number, number]): string | undefined {
  return n < lo || n > hi ? `${n} steps: a tour of this change has ${lo}-${hi}` : undefined
}
