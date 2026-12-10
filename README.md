# MergeLane

Resolve git merge conflicts in VS Code with a 3-pane view: **Yours | Result | Theirs**.

![The 3-pane merge window](images/merge-window.jpg)

## Features

### Conflicts list

![List of conflicted files](images/conflicts-list.jpg)

- Every conflicted file with its **Yours / Theirs** status (Modified, Deleted, Added)
- **Accept Yours**, **Accept Theirs** (multi-select with Shift / Cmd), **Merge…** (or double-click)
- Delete/modify, rename, binary and file/folder conflicts get a clear "keep or delete" choice
- When everything is resolved: **Commit Merge** / **Continue Rebase**, or **Abort**

![Keep or delete choice for a delete/modify conflict](images/delete-conflict.jpg)

### 3-pane merge window
**Yours (left) | Result (middle, editable) | Theirs (right)**

![A change applied to the result](images/merge-applied.jpg)

- The result starts from the common base
- `≫` / `≪` apply a change, `✕` ignores it, `⤵` appends the second side of a conflict
- Ribbons connect each change to where it lands in the result
- Word-level highlighting, synced scrolling, line numbers
- Toolbar: previous / next difference (Alt+↑ / Alt+↓), apply non-conflicting changes from left / both / right, whitespace mode, undo
- Status: "No changes. 2 conflicts." → "✔ All conflicts resolved"
- Footer: Accept Left / Accept Right (whole file), Cancel, Apply (Ctrl/Cmd+Enter)
- Keeps line endings (CRLF/LF), BOM, missing final newline and executable bit

## How to use

1. Run a merge, rebase, cherry-pick or stash pop that leaves conflicts.
2. Open the conflicts list in any of these ways:
   - the **⚠ N Conflicts** item in the status bar
   - the popup that appears after a pull or merge
   - the Source Control title bar
   - the command **MergeLane: Resolve Conflicts…**
3. Pick a file and choose **Merge…**, resolve the changes, then **Apply**.
4. Choose **Commit Merge** or **Continue Rebase**.

You can also right-click a file under **Merge Changes** in Source Control or in the Explorer, or use the editor title bar of a conflicted file.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `mergeLane.notifyOnConflicts` | `true` | Show a popup when conflicts appear |
| `mergeLane.autoApplyNonConflicting` | `false` | Apply non-conflicting changes when the merge window opens |
| `mergeLane.ignoreWhitespace` | `none` | `none`, `trim` or `all` |
| `mergeLane.fontSize` | `0` | Merge window font size (`0` = editor font size + 1) |
| `mergeLane.highlightWords` | `true` | Highlight changed words inside lines |

## Requirements

- VS Code 1.75 or newer
- Git installed

## License

[MIT](LICENSE)

MergeLane is an independent project. It is not affiliated with or endorsed by JetBrains or Google.
