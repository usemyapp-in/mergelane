'use strict';
/*
 * Git access for Merge Studio. Uses the git CLI only (no VS Code API), so it
 * can be unit-tested with plain Node.
 */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');

let gitBinary = 'git';
function setGitPath(p) { if (p) gitBinary = p; }

function run(cwd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = cp.execFile(
      gitBinary,
      args,
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: 512 * 1024 * 1024,
        env: Object.assign({}, process.env, opts.env || {}, {
          GIT_TERMINAL_PROMPT: '0',
          GIT_OPTIONAL_LOCKS: '0',
          LC_ALL: 'C',
        }),
      },
      (err, stdout, stderr) => {
        const res = { stdout, stderr: stderr.toString('utf8'), code: err ? (err.code || 1) : 0 };
        if (err && !opts.allowFail) {
          const e = new Error((res.stderr || err.message).trim());
          e.result = res;
          reject(e);
        } else resolve(res);
      }
    );
    if (opts.input !== undefined) child.stdin.end(opts.input);
  });
}

async function text(cwd, args, opts) {
  const r = await run(cwd, args, opts);
  return r.stdout.toString('utf8');
}

function isBinaryBuffer(buf) {
  if (!buf) return false;
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  // not valid UTF-8 -> treat as binary so we never corrupt it
  const s = buf.toString('utf8');
  if (s.indexOf('�') >= 0 && !Buffer.from(s, 'utf8').equals(buf)) return true;
  return false;
}

function statusLabel(hasBase, hasSide) {
  if (!hasSide) return hasBase ? 'Deleted' : 'Absent';
  return hasBase ? 'Modified' : 'Added';
}

class GitRepo {
  constructor(root, gitDir) {
    this.root = root;
    this.gitDir = gitDir;
  }

  static async open(folder) {
    try {
      const root = (await text(folder, ['rev-parse', '--show-toplevel'])).trim();
      const gitDir = (await text(root, ['rev-parse', '--absolute-git-dir'])).trim();
      if (!root) return null;
      return new GitRepo(root, gitDir);
    } catch (e) {
      return null;
    }
  }

  abs(rel) { return path.join(this.root, rel); }

  exists(name) { return fs.existsSync(path.join(this.gitDir, name)); }

  /** Which operation is in progress: merge | rebase | cherry-pick | revert | null */
  operation() {
    if (this.exists('rebase-merge') || this.exists('rebase-apply')) return 'rebase';
    if (this.exists('MERGE_HEAD')) return 'merge';
    if (this.exists('CHERRY_PICK_HEAD')) return 'cherry-pick';
    if (this.exists('REVERT_HEAD')) return 'revert';
    return null;
  }

  readGitFile(name) {
    try { return fs.readFileSync(path.join(this.gitDir, name), 'utf8').trim(); } catch (e) { return ''; }
  }

  async revName(rev) {
    if (!rev) return '';
    const n = (await text(this.root, ['name-rev', '--name-only', '--no-undefined', '--exclude=refs/tags/*', rev], { allowFail: true })).trim();
    if (n && !/^undefined$/.test(n)) return n.replace(/^remotes\//, '').replace(/[~^].*$/, '') || n;
    return (await text(this.root, ['rev-parse', '--short', rev], { allowFail: true })).trim();
  }

  async commitInfo(rev) {
    if (!rev) return null;
    const out = (await text(this.root, ['log', '-1', '--format=%h%x00%an%x00%ar%x00%s', rev, '--'], { allowFail: true })).trim();
    if (!out) return null;
    const [hash, author, when, subject] = out.split('\0');
    return { hash, author, when, subject };
  }

  /**
   * Labels for "ours" (stage 2) and "theirs" (stage 3).
   * During a rebase git swaps the meaning: ours = branch being rebased onto.
   */
  async labels() {
    const op = this.operation();
    const head = (await text(this.root, ['rev-parse', '--abbrev-ref', 'HEAD'], { allowFail: true })).trim();
    let ours = head && head !== 'HEAD' ? head : await this.revName('HEAD');
    let theirs = '';
    let theirsRev = null;
    if (op === 'merge') {
      theirsRev = 'MERGE_HEAD';
      const msg = this.readGitFile('MERGE_MSG').split('\n')[0];
      const m = msg.match(/^Merge (?:remote-tracking )?branch(?:es)? '([^']+)'/) || msg.match(/^Merge commit '([^']+)'/);
      theirs = m ? m[1] : await this.revName('MERGE_HEAD');
    } else if (op === 'rebase') {
      const dir = this.exists('rebase-merge') ? 'rebase-merge' : 'rebase-apply';
      const headName = this.readGitFile(dir + '/head-name').replace(/^refs\/heads\//, '');
      const onto = this.readGitFile(dir + '/onto');
      ours = (await this.revName(onto)) || 'upstream';
      theirsRev = this.exists('REBASE_HEAD') ? 'REBASE_HEAD' : null;
      const info = theirsRev ? await this.commitInfo(theirsRev) : null;
      theirs = (headName || 'your branch') + (info ? ` @ ${info.hash}` : '');
    } else if (op === 'cherry-pick') {
      theirsRev = 'CHERRY_PICK_HEAD';
      const info = await this.commitInfo(theirsRev);
      theirs = info ? `${info.hash} ${info.subject}` : 'cherry-picked commit';
    } else if (op === 'revert') {
      theirsRev = 'REVERT_HEAD';
      const info = await this.commitInfo(theirsRev);
      theirs = info ? `revert of ${info.hash}` : 'reverted commit';
    } else {
      // no operation in progress: usually `git stash pop/apply`
      const stash = (await text(this.root, ['rev-parse', '-q', '--verify', 'refs/stash'], { allowFail: true })).trim();
      theirs = stash ? 'Stashed changes' : 'theirs';
    }
    return {
      operation: op,
      ours,
      theirs,
      oursInfo: await this.commitInfo('HEAD'),
      theirsInfo: theirsRev ? await this.commitInfo(theirsRev) : null,
    };
  }

  /** All unmerged paths with their index stages. */
  async conflicts() {
    const out = await run(this.root, ['ls-files', '-u', '-z']);
    const map = new Map();
    for (const entry of out.stdout.toString('utf8').split('\0')) {
      if (!entry) continue;
      const tab = entry.indexOf('\t');
      const [mode, sha, stage] = entry.slice(0, tab).split(' ');
      const p = entry.slice(tab + 1);
      if (!map.has(p)) map.set(p, { path: p, stages: {} });
      map.get(p).stages[stage] = { mode, sha };
    }
    const list = [];
    for (const c of map.values()) {
      const s = c.stages;
      c.hasBase = !!s['1'];
      c.hasOurs = !!s['2'];
      c.hasTheirs = !!s['3'];
      c.yours = statusLabel(c.hasBase, c.hasOurs);
      c.theirs = statusLabel(c.hasBase, c.hasTheirs);
      c.binary = false;
      for (const st of ['1', '2', '3']) {
        if (!s[st]) continue;
        if (s[st].mode === '160000') { c.binary = true; c.submodule = true; break; }
        if (await this.isBinaryBlob(s[st].sha)) { c.binary = true; break; }
      }
      c.mergeable = c.hasOurs && c.hasTheirs && !c.binary;
      c.kind = c.binary ? 'binary'
        : c.hasOurs && c.hasTheirs ? (c.hasBase ? 'both-modified' : 'both-added')
        : c.hasOurs ? (c.hasBase ? 'deleted-by-them' : 'added-by-us')
        : c.hasTheirs ? (c.hasBase ? 'deleted-by-us' : 'added-by-them')
        : 'both-deleted';
      list.push(c);
    }
    list.sort((a, b) => a.path.localeCompare(b.path));
    return list;
  }

  async isBinaryBlob(sha) {
    if (!this.binCache) this.binCache = new Map();
    if (this.binCache.has(sha)) return this.binCache.get(sha);
    const r = await run(this.root, ['cat-file', 'blob', sha], { allowFail: true });
    const bin = isBinaryBuffer(r.stdout.subarray(0, 64 * 1024));
    this.binCache.set(sha, bin);
    return bin;
  }

  /** Buffer of a stage (1=base, 2=ours, 3=theirs) or null when absent. */
  async stage(rel, n) {
    const r = await run(this.root, ['show', `:${n}:${rel}`], { allowFail: true });
    return r.code === 0 ? r.stdout : null;
  }

  async stageMode(rel, n) {
    const out = (await text(this.root, ['ls-files', '-u', '-z', '--', rel])).split('\0');
    for (const e of out) {
      const tab = e.indexOf('\t');
      if (tab < 0) continue;
      const [mode, , stage] = e.slice(0, tab).split(' ');
      if (stage === String(n)) return mode;
    }
    return null;
  }

  /** Load the three versions as text for the merge view. */
  async loadTexts(rel) {
    const [b, o, t] = await Promise.all([this.stage(rel, 1), this.stage(rel, 2), this.stage(rel, 3)]);
    const bom = (buf) => !!buf && buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    const dec = (buf) => {
      if (!buf) return null;
      const s = buf.toString('utf8');
      return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
    };
    return { base: dec(b), ours: dec(o), theirs: dec(t), bom: bom(o) || (!o && bom(t)) };
  }

  async writeFile(rel, buf, mode) {
    const file = this.abs(rel);
    const st = fs.existsSync(file) ? fs.lstatSync(file) : null;
    if (st && st.isDirectory()) throw new Error(`Cannot write ${rel}: a folder with that name exists.`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (mode === '120000') {
      // symlink: blob content is the link target
      if (st) fs.unlinkSync(file);
      fs.symlinkSync(buf.toString('utf8'), file);
      return;
    }
    fs.writeFileSync(file, buf);
    if (mode === '100755') { try { fs.chmodSync(file, 0o755); } catch (e) { /* ignore */ } }
  }

  async removeFile(rel) {
    const file = this.abs(rel);
    try {
      const st = fs.lstatSync(file);
      if (!st.isDirectory()) fs.unlinkSync(file);
    } catch (e) { /* already gone */ }
    await run(this.root, ['rm', '-q', '--cached', '--ignore-unmatch', '--', rel], { allowFail: true });
    // make sure no unmerged entries are left behind
    await run(this.root, ['update-index', '--force-remove', '--', rel], { allowFail: true });
  }

  /** Resolve a whole file with one side. side: 'ours' | 'theirs' */
  async acceptSide(rel, side) {
    const n = side === 'ours' ? 2 : 3;
    const buf = await this.stage(rel, n);
    if (buf === null) {
      await this.removeFile(rel);
      return 'deleted';
    }
    const mode = await this.stageMode(rel, n);
    await this.writeFile(rel, buf, mode);
    await this.stageFile(rel, mode);
    return 'kept';
  }

  /** Save the merged text and mark the file resolved. */
  async saveResult(rel, content, bom) {
    const [mb, mo, mt] = await Promise.all([this.stageMode(rel, 1), this.stageMode(rel, 2), this.stageMode(rel, 3)]);
    // same rule as git: if only one side changed the mode, take that side's mode
    let mode = mo || mt;
    if (mo && mt && mb && mo === mb && mt !== mb) mode = mt;
    let buf = Buffer.from(content, 'utf8');
    if (bom) buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), buf]);
    await this.writeFile(rel, buf, mode === '120000' ? null : mode);
    await this.stageFile(rel, mode);
  }

  /** git add, then set the exec bit in the index: with core.filemode=false (Windows) add ignores it. */
  async stageFile(rel, mode) {
    await run(this.root, ['add', '--', rel]);
    if (mode === '100755' || mode === '100644') {
      await run(this.root, ['update-index', mode === '100755' ? '--chmod=+x' : '--chmod=-x', '--', rel]);
    }
  }

  async finish() {
    const op = this.operation();
    const env = { GIT_EDITOR: 'true', GIT_SEQUENCE_EDITOR: 'true' };
    if (op === 'merge') return text(this.root, ['commit', '--no-edit'], { env });
    if (op === 'rebase') return text(this.root, ['rebase', '--continue'], { env });
    if (op === 'cherry-pick') return text(this.root, ['cherry-pick', '--continue'], { env });
    if (op === 'revert') return text(this.root, ['revert', '--continue'], { env });
    return ''; // e.g. stash pop: resolving the files is all that is needed
  }

  async abort() {
    const op = this.operation();
    if (op === 'merge') return text(this.root, ['merge', '--abort']);
    if (op === 'rebase') return text(this.root, ['rebase', '--abort']);
    if (op === 'cherry-pick') return text(this.root, ['cherry-pick', '--abort']);
    if (op === 'revert') return text(this.root, ['revert', '--abort']);
    throw new Error('No merge, rebase or cherry-pick in progress.');
  }
}

module.exports = { GitRepo, setGitPath, isBinaryBuffer, run };
