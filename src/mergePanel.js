'use strict';
const vscode = require('vscode');
const path = require('path');
const { html } = require('./webview');
const { ConflictsPanel } = require('./conflictsPanel');

/** The 3-pane merge window for one file. */
class MergePanel {
  static panels = new Map();

  static async open(ctx, entry, conflict) {
    const key = entry.repo.root + '::' + conflict.path;
    const existing = MergePanel.panels.get(key);
    if (existing) { existing.panel.reveal(); return existing; }
    const p = new MergePanel(ctx, entry, conflict, key);
    MergePanel.panels.set(key, p);
    return p;
  }

  constructor(ctx, entry, conflict, key) {
    this.ctx = ctx;
    this.entry = entry;
    this.conflict = conflict;
    this.key = key;
    this.dirty = false;
    this.closing = false;
    this.panel = vscode.window.createWebviewPanel(
      'mergeStudio.merge',
      `Merge: ${path.basename(conflict.path)}`,
      vscode.ViewColumn.Active,
      { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(ctx.extUri, 'media')] }
    );
    this.panel.iconPath = new vscode.ThemeIcon('git-merge');
    this.panel.webview.html = html(this.panel.webview, ctx.extUri, {
      title: 'Merge', scripts: ['engine.js', 'syntax.js', 'merge.js'], styles: ['common.css', 'merge.css'],
    });
    this.panel.onDidDispose(() => MergePanel.panels.delete(key));
    this.panel.webview.onDidReceiveMessage((m) => this.onMessage(m).catch((e) => vscode.window.showErrorMessage(e.message)));
  }

  async init() {
    const repo = this.entry.repo;
    const texts = await repo.loadTexts(this.conflict.path);
    this.bom = texts.bom;
    this.warnIfEdited(texts);
    const L = this.entry.labels || (await repo.labels());
    const cfg = vscode.workspace.getConfiguration('mergeStudio');
    const editorCfg = vscode.workspace.getConfiguration('editor');
    this.panel.webview.postMessage({
      type: 'init',
      path: this.conflict.path,
      base: texts.base,
      left: texts.ours,
      right: texts.theirs,
      labels: {
        left: L.ours || 'yours',
        right: L.theirs || 'theirs',
        leftInfo: L.oursInfo,
        rightInfo: L.theirsInfo,
        operation: L.operation,
      },
      settings: {
        wsMode: cfg.get('ignoreWhitespace', 'none'),
        highlightWords: cfg.get('highlightWords', true),
        autoApply: cfg.get('autoApplyNonConflicting', false),
        tabSize: editorCfg.get('tabSize', 4),
        editorFontSize: editorCfg.get('fontSize', 13),
        fontSize: cfg.get('fontSize', 0),
      },
    });
  }

  /** The tool starts from git's versions; warn if the user already hand-edited the file. */
  warnIfEdited(texts) {
    let work;
    try { work = require('fs').readFileSync(this.entry.repo.abs(this.conflict.path), 'utf8'); } catch (e) { return; }
    if (/^<{7}( |$)/m.test(work)) return; // still has git's conflict markers: untouched
    const norm = (s) => (s || '').replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
    if ([texts.ours, texts.theirs, texts.base].some((t) => t !== null && norm(t) === norm(work))) return;
    vscode.window.showWarningMessage(
      `${path.basename(this.conflict.path)} was already edited by hand. This window starts from the git versions, and Apply will replace your edits.`,
      'Open Working Copy'
    ).then((p) => { if (p) vscode.commands.executeCommand('vscode.open', vscode.Uri.file(this.entry.repo.abs(this.conflict.path))); });
  }

  async onMessage(m) {
    switch (m.type) {
      case 'ready': await this.init(); break;
      case 'dirty': this.dirty = !!m.dirty; break;
      case 'save': await this.save(m); break;
      case 'cancel': await this.cancel(); break;
      case 'acceptSide': await this.acceptSide(m.side); break;
      case 'openFile':
        await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(this.entry.repo.abs(this.conflict.path)));
        break;
    }
  }

  async save(m) {
    if (m.unresolved > 0) {
      const ok = await vscode.window.showWarningMessage(
        `There ${m.unresolved === 1 ? 'is 1 unresolved change' : `are ${m.unresolved} unresolved changes`} in ${path.basename(this.conflict.path)}.`,
        { modal: true, detail: 'Unresolved conflicts keep the base text. Save the result and mark the file as resolved anyway?' },
        'Save and Finish'
      );
      if (!ok) return;
    }
    await this.entry.repo.saveResult(this.conflict.path, m.text, this.bom);
    vscode.window.setStatusBarMessage(`$(check) Merged ${this.conflict.path}`, 4000);
    this.done();
  }

  async cancel() {
    if (this.dirty) {
      const ok = await vscode.window.showWarningMessage(
        'Discard your merge changes for this file?', { modal: true }, 'Discard'
      );
      if (!ok) return;
    }
    this.panel.dispose();
  }

  async acceptSide(side) {
    const L = this.entry.labels || {};
    const label = side === 'ours' ? `yours (${L.ours || 'left'})` : `theirs (${L.theirs || 'right'})`;
    if (this.dirty) {
      const ok = await vscode.window.showWarningMessage(
        `Replace the whole file with ${label}?`, { modal: true, detail: 'Your merge changes in this window will be lost.' }, 'Accept'
      );
      if (!ok) return;
    }
    await this.entry.repo.acceptSide(this.conflict.path, side);
    this.done();
  }

  async done() {
    this.panel.dispose();
    await this.ctx.manager.refresh();
    const cp = ConflictsPanel.panels.get(this.entry.repo.root);
    const entry = this.ctx.manager.repos.get(this.entry.repo.root);
    if (cp) cp.panel.reveal();
    else if (entry && entry.conflicts.length) ConflictsPanel.show(this.ctx, entry);
    if (entry && entry.conflicts.length === 0 && entry.repo.operation()) {
      this.ctx.resolver.finish(entry);
    }
  }
}

module.exports = { MergePanel };
