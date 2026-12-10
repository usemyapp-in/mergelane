# Merge Studio – Android Studio style merge for VS Code

Resolve git conflicts the JetBrains / Android Studio way.

## Conflicts dialog
`Merge Studio: Resolve Conflicts…` (status bar **⚠ N Conflicts**, the Source Control title bar, or the popup after a pull/merge).

- Every conflicted file with **Yours / Theirs** status (Modified, Deleted, Added)
- **Accept Yours**, **Accept Theirs** (multi-select with Shift / Cmd), **Merge…** (or double-click)
- Delete/modify, rename, binary and file/folder conflicts get a clear "keep or delete" choice
- When everything is resolved: **Commit Merge** / **Continue Rebase**, or **Abort**

## 3-pane merge window
**Yours (left) | Result (middle, editable) | Theirs (right)**

- Result starts from the common base, exactly like Android Studio
- `≫` / `≪` apply a change, `✕` ignores it, `⤵` appends the second side of a conflict
- Ribbons connect each change to where it lands in the Result
- Word-level highlighting, synced scrolling, line numbers
- Toolbar: previous / next difference (Alt+↑ / Alt+↓), apply non-conflicting changes from left / both / right, whitespace mode, undo
- Status: "No changes. 2 conflicts." → "✔ All conflicts resolved"
- Footer: Accept Left / Accept Right (whole file), Cancel, Apply (Ctrl/Cmd+Enter)
- Keeps line endings (CRLF/LF), BOM, missing final newline and executable bit

Also available from the right-click menu on files under **Merge Changes** in Source Control, the Explorer, and the editor title bar of a conflicted file.

## Settings
- `mergeStudio.notifyOnConflicts` – popup when conflicts appear (default on)
- `mergeStudio.autoApplyNonConflicting` – apply non-conflicting changes on open (default off)
- `mergeStudio.ignoreWhitespace` – `none` | `trim` | `all`
- `mergeStudio.highlightWords` – word-level highlighting (default on)

## Test playground
`bash test/make-conflicts.sh /tmp/crazy-conflicts` creates a repo with 23 kinds of conflicts.
