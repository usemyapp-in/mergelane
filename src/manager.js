'use strict';
const vscode = require('vscode');
const path = require('path');
const { GitRepo } = require('./git');

/** Tracks git repos in the workspace and their conflict state. */
class RepoManager {
  constructor(context) {
    this.context = context;
    this.repos = new Map(); // root -> {repo, conflicts, labels}
    this.listeners = new Set();
    this.watchers = [];
    this.timer = null;
    this.notifiedFor = new Set();

    this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    this.status.command = 'mergeStudio.showConflicts';
    context.subscriptions.push(this.status);

    context.subscriptions.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.discover()),
      vscode.window.onDidChangeWindowState((s) => { if (s.focused) this.schedule(); }),
      vscode.workspace.onDidSaveTextDocument(() => this.schedule())
    );
  }

  onChange(fn) { this.listeners.add(fn); return { dispose: () => this.listeners.delete(fn) }; }

  async discover() {
    for (const w of this.watchers) w.dispose();
    this.watchers = [];
    const folders = vscode.workspace.workspaceFolders || [];
    const found = new Map();
    for (const f of folders) {
      const repo = await GitRepo.open(f.uri.fsPath);
      if (repo && !found.has(repo.root)) found.set(repo.root, repo);
    }
    for (const root of [...this.repos.keys()]) if (!found.has(root)) this.repos.delete(root);
    for (const [root, repo] of found) {
      if (!this.repos.has(root)) this.repos.set(root, { repo, conflicts: [], labels: null });
      const pattern = new vscode.RelativePattern(
        vscode.Uri.file(repo.gitDir),
        '{index,MERGE_HEAD,CHERRY_PICK_HEAD,REVERT_HEAD,REBASE_HEAD,rebase-merge/**,rebase-apply/**}'
      );
      const w = vscode.workspace.createFileSystemWatcher(pattern);
      w.onDidChange(() => this.schedule());
      w.onDidCreate(() => this.schedule());
      w.onDidDelete(() => this.schedule());
      this.watchers.push(w);
    }
    await this.refresh();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 300);
  }

  async refresh() {
    for (const entry of this.repos.values()) {
      try {
        entry.conflicts = await entry.repo.conflicts();
        entry.labels = entry.conflicts.length || entry.repo.operation() ? await entry.repo.labels() : null;
      } catch (e) {
        entry.conflicts = [];
        entry.labels = null;
      }
    }
    this.updateUi();
    for (const fn of this.listeners) { try { fn(); } catch (e) { console.error(e); } }
  }

  total() {
    let n = 0;
    for (const e of this.repos.values()) n += e.conflicts.length;
    return n;
  }

  updateUi() {
    const total = this.total();
    const files = [];
    for (const e of this.repos.values()) for (const c of e.conflicts) files.push(vscode.Uri.file(path.join(e.repo.root, c.path)).fsPath);
    vscode.commands.executeCommand('setContext', 'mergeStudio.hasConflicts', total > 0);
    vscode.commands.executeCommand('setContext', 'mergeStudio.conflictedFiles', files);

    const anyOp = [...this.repos.values()].some((e) => e.repo.operation());
    if (total > 0) {
      this.status.text = `$(git-merge) ${total} Conflict${total === 1 ? '' : 's'}`;
      this.status.tooltip = 'Merge Studio: resolve conflicts';
      this.status.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
      this.status.show();
    } else if (anyOp) {
      this.status.text = '$(check) Conflicts resolved';
      this.status.tooltip = 'Merge Studio: all conflicts resolved – click to finish';
      this.status.backgroundColor = undefined;
      this.status.show();
    } else {
      this.status.hide();
    }

    // one notification per merge (keyed by repo + MERGE_HEAD-ish state)
    const cfg = vscode.workspace.getConfiguration('mergeStudio');
    for (const e of this.repos.values()) {
      const key = e.repo.root + ':' + (e.repo.readGitFile('MERGE_HEAD') || e.repo.readGitFile('REBASE_HEAD') ||
        e.repo.readGitFile('CHERRY_PICK_HEAD') || e.repo.readGitFile('ORIG_HEAD'));
      if (e.conflicts.length && !this.notifiedFor.has(key)) {
        this.notifiedFor.add(key);
        if (cfg.get('notifyOnConflicts', true)) {
          const n = e.conflicts.length;
          vscode.window
            .showWarningMessage(
              `Merge conflicts in ${n} file${n === 1 ? '' : 's'} (${path.basename(e.repo.root)}).`,
              'Resolve Conflicts…'
            )
            .then((pick) => { if (pick) vscode.commands.executeCommand('mergeStudio.showConflicts', e.repo.root); });
        }
      }
    }
  }

  /** Find the repo entry and conflict record for a file uri. */
  find(uri) {
    const fsPath = uri.fsPath;
    const entries = [...this.repos.values()].sort((a, b) => b.repo.root.length - a.repo.root.length);
    for (const e of entries) {
      const rel = path.relative(e.repo.root, fsPath);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const relPosix = rel.split(path.sep).join('/');
      const c = e.conflicts.find((x) => x.path === relPosix);
      return { entry: e, rel: relPosix, conflict: c || null };
    }
    return null;
  }

  async pickRepo(root) {
    const entries = [...this.repos.values()];
    if (root) return this.repos.get(root) || null;
    const withConflicts = entries.filter((e) => e.conflicts.length || e.repo.operation());
    const list = withConflicts.length ? withConflicts : entries;
    if (list.length === 0) return null;
    if (list.length === 1) return list[0];
    const pick = await vscode.window.showQuickPick(
      list.map((e) => ({ label: path.basename(e.repo.root), description: `${e.conflicts.length} conflicts`, e })),
      { placeHolder: 'Choose a repository' }
    );
    return pick ? pick.e : null;
  }
}

module.exports = { RepoManager };
