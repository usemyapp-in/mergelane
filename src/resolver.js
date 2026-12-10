'use strict';
const vscode = require('vscode');
const path = require('path');
const { MergePanel } = require('./mergePanel');
const { ConflictsPanel } = require('./conflictsPanel');

/** Decides how each kind of conflict is resolved (3-pane view or a choice dialog). */
class Resolver {
  constructor(ctx) { this.ctx = ctx; }

  async resolveFile(entry, rel) {
    const c = entry.conflicts.find((x) => x.path === rel);
    if (!c) {
      vscode.window.showInformationMessage(`${rel} has no unresolved conflict.`);
      return;
    }
    if (c.mergeable) {
      await MergePanel.open(this.ctx, entry, c);
      return;
    }
    await this.chooseDialog(entry, c);
  }

  async chooseDialog(entry, c) {
    const L = entry.labels || {};
    const ours = L.ours || 'yours';
    const theirs = L.theirs || 'theirs';
    const name = path.basename(c.path);
    let message;
    let detail;
    const options = [];
    const add = (title, side) => options.push({ title, side });

    if (c.binary) {
      message = `${name} is a binary file and cannot be merged line by line.`;
      detail = `Choose which version to keep.\n\nYours (${ours}): ${c.yours}\nTheirs (${theirs}): ${c.theirs}`;
      add(c.hasOurs ? `Use Yours (${ours})` : `Delete (as in ${ours})`, 'ours');
      add(c.hasTheirs ? `Use Theirs (${theirs})` : `Delete (as in ${theirs})`, 'theirs');
    } else if (c.kind === 'deleted-by-them') {
      message = `${name} was modified in ${ours} (yours) but deleted in ${theirs}.`;
      detail = 'Keep your modified file, or delete it?';
      add('Keep Modified File', 'ours');
      add('Delete File', 'theirs');
    } else if (c.kind === 'deleted-by-us') {
      message = `${name} was deleted in ${ours} (yours) but modified in ${theirs}.`;
      detail = 'Keep their modified file, or delete it?';
      add('Keep Modified File', 'theirs');
      add('Delete File', 'ours');
    } else if (c.kind === 'added-by-us') {
      message = `${name} exists only in ${ours} (yours).`;
      detail = 'This usually comes from a rename or a file/folder clash on the other branch. Keep the file?';
      add('Keep File', 'ours');
      add('Delete File', 'theirs');
    } else if (c.kind === 'added-by-them') {
      message = `${name} exists only in ${theirs}.`;
      detail = 'This usually comes from a rename or a file/folder clash on your branch. Keep the file?';
      add('Keep File', 'theirs');
      add('Delete File', 'ours');
    } else if (c.kind === 'both-deleted') {
      message = `${name} was deleted (or renamed) on both branches.`;
      detail = 'Confirm the deletion to mark it resolved.';
      add('Delete File', 'ours');
    } else {
      message = `${name} cannot be merged in the 3-way view.`;
      add(`Use Yours (${ours})`, 'ours');
      add(`Use Theirs (${theirs})`, 'theirs');
    }
    if (c.hasOurs || c.hasTheirs) options.push({ title: 'Show File', side: 'show' });

    const pick = await vscode.window.showWarningMessage(message, { modal: true, detail }, ...options);
    if (!pick) return;
    if (pick.side === 'show') {
      await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(entry.repo.abs(c.path)));
      return;
    }
    const res = await entry.repo.acceptSide(c.path, pick.side);
    vscode.window.setStatusBarMessage(`$(check) ${name}: ${res === 'deleted' ? 'deleted' : 'resolved'}`, 4000);
    await this.ctx.manager.refresh();
  }

  async finish(entry) {
    const repo = entry.repo;
    const op = repo.operation();
    const verb = { merge: 'Commit Merge', rebase: 'Continue Rebase', 'cherry-pick': 'Continue Cherry-pick', revert: 'Continue Revert' }[op] || 'Commit';
    const left = (await repo.conflicts()).length;
    if (left) {
      vscode.window.showWarningMessage(`${left} file(s) still have conflicts.`);
      return;
    }
    if (!op) {
      vscode.window.showInformationMessage('All conflicts resolved. Nothing to commit for this operation (for example after a stash pop).');
      return;
    }
    const ok = await vscode.window.showInformationMessage(`All conflicts resolved. ${verb} now?`, { modal: true }, verb);
    if (!ok) return;
    try {
      await repo.finish();
      vscode.window.showInformationMessage(`${verb}: done.`);
    } catch (e) {
      vscode.window.showErrorMessage(`${verb} failed: ${e.message}`);
    }
    await this.ctx.manager.refresh();
  }

  async abort(entry) {
    const repo = entry.repo;
    const op = repo.operation();
    if (!op) return;
    const ok = await vscode.window.showWarningMessage(
      `Abort the ${op}?`,
      { modal: true, detail: 'All merge changes will be thrown away and the branch goes back to how it was before.' },
      `Abort ${op}`
    );
    if (!ok) return;
    for (const p of MergePanel.panels.values()) if (p.entry.repo.root === repo.root) p.panel.dispose();
    try {
      await repo.abort();
    } catch (e) {
      vscode.window.showErrorMessage(e.message);
    }
    await this.ctx.manager.refresh();
    const cp = ConflictsPanel.panels.get(repo.root);
    if (cp) cp.panel.dispose();
  }
}

module.exports = { Resolver };
