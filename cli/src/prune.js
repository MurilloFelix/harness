import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { locateSlice, openProject } from './board.js';
import { latestByBranch, listPullRequests } from './github.js';

// Limpa o que sobrou dos cards mergeados: o worktree e a branch (local e remota). Só apaga
// depois de o `gh` confirmar o merge do PR da branch, e nunca à força: worktree com mudanças
// fica, e o relatório diz por quê. PR fechado sem merge não é apagado: é decisão do dono.

export function planPrune(dir, { pullRequestsFor = listPullRequests } = {}) {
  const project = openProject(dir);
  // Um repositório por vez: no workspace, cada um tem os seus PRs.
  const byRepo = new Map();
  for (const repo of project.repos.filter((entry) => entry.git)) {
    const pullRequests = pullRequestsFor(repo.dir);
    if (!pullRequests) {
      throw new Error(`sem o gh (ou sem login, ou sem remoto no GitHub) não dá para confirmar o merge em ${repo.dir}: nada foi apagado`);
    }
    byRepo.set(repo.dir, latestByBranch(pullRequests));
  }
  const merged = [];
  const closed = [];
  // Card em mais de um repositório: cada um é limpo quando o PR dele é mergeado.
  for (const card of project.cards) {
    for (const { repo, branch, worktree } of locateSlice(project, card).parts) {
      if (!branch) continue;
      const pr = byRepo.get(repo.dir)?.get(branch);
      if (pr?.state === 'MERGED') merged.push({ id: card.id, titulo: card.titulo, repoName: repo.name, repoDir: repo.dir, branch, worktree, pr: pr.number });
      else if (pr?.state === 'CLOSED') closed.push({ id: card.id, titulo: card.titulo, repoName: repo.name, branch, pr: pr.number, url: pr.url });
    }
  }
  return { root: project.root, merged, closed };
}

export function prune(dir, { dryRun = false, pullRequestsFor = listPullRequests } = {}) {
  const plan = planPrune(dir, { pullRequestsFor });
  const results = plan.merged.map((target) => {
    const git = (...args) => execFileSync('git', ['-C', target.repoDir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const steps = [];
    if (target.worktree) {
      if (!fs.existsSync(target.worktree)) {
        if (!dryRun) git('worktree', 'prune');
        steps.push('worktree já não existia: registro limpo');
      } else {
        const dirty = execFileSync('git', ['-C', target.worktree, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
        if (dirty) return { ...target, kept: `o worktree tem mudanças sem commit (${target.worktree}): confira e apague à mão` };
        if (!dryRun) {
          try {
            git('worktree', 'remove', target.worktree);
          } catch (error) {
            return { ...target, kept: `não consegui remover o worktree: ${firstLine(error)}` };
          }
        }
        steps.push(`worktree removido (${target.worktree})`);
      }
    }
    if (!dryRun) git('branch', '-D', target.branch);
    steps.push(`branch ${target.branch} apagada`);
    if (remoteHas(git, target.branch)) {
      if (!dryRun) {
        try {
          git('push', 'origin', '--delete', target.branch);
          steps.push('branch remota apagada');
        } catch (error) {
          steps.push(`branch remota ficou: ${firstLine(error)}`);
        }
      } else {
        steps.push('branch remota apagada');
      }
    }
    return { ...target, steps };
  });
  return { dryRun, results, closed: plan.closed };
}

function remoteHas(git, branch) {
  try {
    return git('ls-remote', '--heads', 'origin', branch).trim() !== '';
  } catch {
    return false;
  }
}

function firstLine(error) {
  return String(error.stderr || error.message).trim().split(/\r?\n/)[0];
}

export function formatPrune({ dryRun, results, closed }) {
  const lines = [];
  if (results.length === 0) lines.push('Nenhum card mergeado com branch ou worktree sobrando.');
  for (const result of results) {
    lines.push(`#${result.id} ${result.titulo} (PR ${result.pr} mergeado${result.repoName ? `, em ${result.repoName}` : ''})`);
    if (result.kept) lines.push(`  ficou: ${result.kept}`);
    else for (const step of result.steps) lines.push(`  ${dryRun ? 'seria: ' : ''}${step}`);
  }
  if (closed.length > 0) {
    lines.push('', 'PR fechado sem merge (não apaguei: o dono decide se o card é descartado ou se o PR volta):');
    for (const card of closed) lines.push(`  #${card.id} ${card.titulo}: ${card.branch}${card.repoName ? ` em ${card.repoName}` : ''} (${card.url})`);
  }
  if (dryRun && results.length > 0) lines.push('', 'Nada foi apagado (--dry-run). Rode sem a opção para limpar.');
  return lines.join('\n');
}
