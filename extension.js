'use strict';
const vscode = require('vscode');
const { RepoManager } = require('./src/manager');
const { Resolver } = require('./src/resolver');
const { ConflictsPanel } = require('./src/conflictsPanel');
const { setGitPath } = require('./src/git');

function uriFrom(arg) {
  if (!arg) {
    const ed = vscode.window.activeTextEditor;
    return ed ? ed.document.uri : null;
  }
  if (arg instanceof vscode.Uri) return arg;
  if (arg.resourceUri) return arg.resourceUri; // SCM resource state
  if (arg.uri) return arg.uri;
  return null;
}

function urisFrom(arg, all) {
  const list = Array.isArray(all) && all.length ? all : [arg];
  return list.map(uriFrom).filter(Boolean);
}

async function activate(context) {
  const gitPath = vscode.workspace.getConfiguration('git').get('path');
  if (typeof gitPath === 'string') setGitPath(gitPath);
  else if (Array.isArray(gitPath) && gitPath.length) setGitPath(gitPath[0]);

  const manager = new RepoManager(context);
  const ctx = { extUri: context.extensionUri, manager, resolver: null };
  ctx.resolver = new Resolver(ctx);

  const showConflicts = async (root) => {
    if (typeof root !== 'string') root = undefined;
    await manager.refresh();
    const entry = await manager.pickRepo(root);
    if (!entry) {
      vscode.window.showInformationMessage('Merge Studio: no git repository found in this workspace.');
      return;
    }
    ConflictsPanel.show(ctx, entry);
  };

  const openMerge = async (arg, all) => {
    await manager.refresh();
    const uris = urisFrom(arg, all);
    if (!uris.length) { await showConflicts(); return; }
    for (const uri of uris) {
      const hit = manager.find(uri);
      if (!hit || !hit.conflict) {
        vscode.window.showInformationMessage(`${vscode.workspace.asRelativePath(uri)} has no merge conflict.`);
        continue;
      }
      await ctx.resolver.resolveFile(hit.entry, hit.rel);
    }
  };

  const accept = (side) => async (arg, all) => {
    await manager.refresh();
    for (const uri of urisFrom(arg, all)) {
      const hit = manager.find(uri);
      if (hit && hit.conflict) await hit.entry.repo.acceptSide(hit.rel, side);
    }
    await manager.refresh();
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('mergeStudio.showConflicts', showConflicts),
    vscode.commands.registerCommand('mergeStudio.openMerge', openMerge),
    vscode.commands.registerCommand('mergeStudio.acceptYours', accept('ours')),
    vscode.commands.registerCommand('mergeStudio.acceptTheirs', accept('theirs')),
    vscode.commands.registerCommand('mergeStudio.refresh', () => manager.refresh()),
    vscode.commands.registerCommand('mergeStudio.finish', async () => {
      const e = await manager.pickRepo();
      if (e) await ctx.resolver.finish(e);
    }),
    vscode.commands.registerCommand('mergeStudio.abort', async () => {
      const e = await manager.pickRepo();
      if (e) await ctx.resolver.abort(e);
    })
  );

  await manager.discover();
}

function deactivate() {}

module.exports = { activate, deactivate };
