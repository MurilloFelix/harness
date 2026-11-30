import fs from 'node:fs';
import path from 'node:path';
import { createGit } from '../git.js';
import { layoutOf } from '../layout.js';

// Avisa quando algo que muda o quadro muda no disco: os documentos do Harness (`.harness/`, ou
// `docs/` no formato antigo, do checkout principal e de cada worktree), o harness.yml e as
// referências do git (branch nova, merge, worktree criado ou removido). Os avisos que chegam
// juntos viram um só.
export function watchProject(root, onChange, { debounceMs = 250 } = {}) {
  const watchers = new Map();
  let timer = null;

  const fire = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      refresh();
      onChange();
    }, debounceMs);
  };

  function targets() {
    const layout = layoutOf(root);
    const list = [path.join(root, layout.base), path.join(root, layout.config)];
    // No workspace, cada repositório da lista; fora dele, o do projeto.
    for (const repo of layout.workspace ? layout.repos.map((name) => path.join(root, name)) : [root]) {
      list.push(path.join(repo, '.git', 'refs'), path.join(repo, '.git', 'worktrees'));
      try {
        for (const tree of createGit(repo).worktreesByBranch().values()) list.push(path.join(tree, layoutOf(tree).base));
      } catch {
        // Sem git (ou git quebrado): fica só com o que está no disco.
      }
    }
    return new Set(list.map((item) => path.resolve(item)).filter((item) => fs.existsSync(item)));
  }

  // Worktree que nasce ou some muda a lista do que vigiar: ela é refeita a cada aviso.
  function refresh() {
    const wanted = targets();
    for (const [target, watcher] of watchers) {
      if (wanted.has(target)) continue;
      watcher.close();
      watchers.delete(target);
    }
    for (const target of wanted) {
      if (watchers.has(target)) continue;
      try {
        const recursive = fs.statSync(target).isDirectory();
        watchers.set(target, fs.watch(target, { recursive }, fire).on('error', () => {}));
      } catch {
        // Pasta que sumiu entre a lista e o watch: entra na próxima volta.
      }
    }
  }

  refresh();
  return {
    close() {
      clearTimeout(timer);
      for (const watcher of watchers.values()) watcher.close();
      watchers.clear();
    },
  };
}
