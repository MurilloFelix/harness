import { execFileSync } from 'node:child_process';
import path from 'node:path';

export function createGit(dir) {
  const run = (args) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const tryRun = (args) => {
    try {
      return run(args);
    } catch {
      return null;
    }
  };

  return {
    // O checkout principal é o primeiro da lista de worktrees: é nele que fica a integração.
    mainWorktree() {
      return worktrees(run(['worktree', 'list', '--porcelain']))[0].path;
    },
    topLevel() {
      return path.normalize(run(['rev-parse', '--show-toplevel']).trim());
    },
    worktreesByBranch() {
      const map = new Map();
      for (const tree of worktrees(run(['worktree', 'list', '--porcelain']))) {
        if (tree.branch) map.set(tree.branch, tree.path);
      }
      return map;
    },
    localBranches(prefixes) {
      const patterns = prefixes.map((prefix) => `refs/heads/${prefix}*`);
      return run(['for-each-ref', '--format=%(refname:short)', ...patterns])
        .split(/\r?\n/)
        .filter(Boolean);
    },
    listFiles(branch, folder) {
      const output = tryRun(['ls-tree', '--name-only', `${branch}:${folder}`]);
      return output ? output.split(/\r?\n/).filter(Boolean) : [];
    },
    readFile(branch, file) {
      return tryRun(['show', `${branch}:${file}`]);
    },
  };
}

function worktrees(porcelain) {
  const list = [];
  let current = null;
  for (const line of porcelain.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) {
      current = { path: path.normalize(line.slice('worktree '.length)), branch: null };
      list.push(current);
    } else if (current && line.startsWith('branch refs/heads/')) {
      current.branch = line.slice('branch refs/heads/'.length);
    }
  }
  return list;
}
