'use strict';
const vscode = require('vscode');
const path = require('path');
const { html } = require('./webview');

/** Android Studio "Conflicts" dialog, one per repository. */
class ConflictsPanel {
  static panels = new Map();

  static show(ctx, entry) {
    const existing = ConflictsPanel.panels.get(entry.repo.root);
    if (existing) { existing.panel.reveal(); existing.post(); return existing; }
    const p = new ConflictsPanel(ctx, entry);
    ConflictsPanel.panels.set(entry.repo.root, p);
    return p;
  }

  static refreshAll() { for (const p of ConflictsPanel.panels.values()) p.post(); }

  constructor(ctx, entry) {
    this.ctx = ctx; // {extUri, manager, resolver}
    this.entry = entry;
    this.panel = vscode.window.createWebviewPanel(
      'mergeStudio.conflicts',
      `Conflicts – ${path.basename(entry.repo.root)}`,
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extUri, 'media')] }
    );
    this.panel.iconPath = new vscode.ThemeIcon('git-merge');
    this.panel.webview.html = html(this.panel.webview, ctx.extUri, {
      title: 'Conflicts', scripts: ['conflicts.js'], styles: ['common.css', 'conflicts.css'],
    });
    this.sub = ctx.manager.onChange(() => this.post());
    this.panel.onDidDispose(() => { this.sub.dispose(); ConflictsPanel.panels.delete(entry.repo.root); });
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m).catch((e) => vscode.window.showErrorMessage(e.message)));
  }

  post() {
    const e = this.ctx.manager.repos.get(this.entry.repo.root) || this.entry;
    this.entry = e;
    const labels = e.labels || {};
    this.panel.webview.postMessage({
      type: 'data',
      repoName: path.basename(e.repo.root),
      operation: e.repo.operation(),
      ours: labels.ours || 'yours',
      theirs: labels.theirs || 'theirs',
      files: e.conflicts.map((c) => ({
        path: c.path, yours: c.yours, theirs: c.theirs, kind: c.kind, binary: c.binary, mergeable: c.mergeable,
      })),
    });
  }

  async onMessage(m) {
    const repo = this.entry.repo;
    const r = this.ctx.resolver;
    switch (m.type) {
      case 'ready': this.post(); break;
      case 'merge': await r.resolveFile(this.entry, m.path); break;
      case 'accept': {
        for (const p of m.paths) await repo.acceptSide(p, m.side);
        await this.ctx.manager.refresh();
        break;
      }
      case 'open': {
        const uri = vscode.Uri.file(repo.abs(m.path));
        await vscode.commands.executeCommand('vscode.open', uri);
        break;
      }
      case 'finish': await r.finish(this.entry); break;
      case 'abort': await r.abort(this.entry); break;
      case 'refresh': await this.ctx.manager.refresh(); break;
      case 'close': this.panel.dispose(); break;
    }
  }
}

module.exports = { ConflictsPanel };
