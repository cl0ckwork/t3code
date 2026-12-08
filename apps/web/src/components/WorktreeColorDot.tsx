import type { CSSProperties } from "react";

export function worktreeColorVar(color: number): string {
  return `var(--worktree-${color})`;
}

/** Inline style for an element with the `worktree-fade` class. */
export function worktreeFadeStyle(color: number | null): CSSProperties | undefined {
  return color === null
    ? undefined
    : ({ "--worktree-color": worktreeColorVar(color) } as CSSProperties);
}
