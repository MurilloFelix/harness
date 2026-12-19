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
    // Os worktrees, o checkout principal primeiro: é nele que fica a integração.
    worktreeList() {
      return worktrees(run(['worktree', 'list', '--porcelain']));
    },
    mainWorktree() {
      return this.worktreeList()[0].path;
    },
    topLevel() {
      return path.normalize(run(['rev-parse', '--show-toplevel']).trim());
    },
    worktreesByBranch() {
      return byBranch(this.worktreeList());
    },
    localBranches() {
      return [...this.branchTips().keys()];
    },
    // Cada branch local e o commit da ponta dela, numa chamada só.
    branchTips() {
      const tips = new Map();
      for (const line of run(['for-each-ref', '--format=%(objectname) %(refname:short)', 'refs/heads/']).split(/\r?\n/)) {
        const space = line.indexOf(' ');
        if (space > 0) tips.set(line.slice(space + 1), line.slice(0, space));
      }
      return tips;
    },
    // Os arquivos que mudaram entre dois commits, ou null se algum deles não existe aqui.
    changedFiles(from, to) {
      const output = tryRun(['diff', '--name-only', '-z', from, to]);
      return output === null ? null : output.split('\0').filter(Boolean);
    },
    listFiles(branch, folder) {
      const output = tryRun(['ls-tree', '--name-only', `${branch}:${folder}`]);
      return output ? output.split(/\r?\n/).filter(Boolean) : [];
    },
    readFile(branch, file) {
      return tryRun(['show', `${branch}:${file}`]);
    },
    // Os bytes do arquivo na branch (a evidência pode ser uma imagem), ou null se não existir.
    readBytes(branch, file) {
      try {
        return execFileSync('git', ['-C', dir, 'show', `${branch}:${file}`], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
      } catch {
        return null;
      }
    },
  };
}

export function byBranch(list) {
  const map = new Map();
  for (const tree of list) {
    if (tree.branch) map.set(tree.branch, tree.path);
  }
  return map;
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
