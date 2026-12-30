import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findShell, runCommand, verificationCommands } from './baseline.js';
import { findCard, locateSlice, openProject } from './board.js';
import { parseFrontMatter } from './frontmatter.js';
import { ciSummary, viewPullRequest } from './github.js';
import { HARNESS_DIR, projectFileFor } from './layout.js';
import { autonomyOf } from './pilot.js';
import { readSlice } from './slice.js';

// `harness merge <card>`: no modo piloto, o agente mergeia na integração o PR que passou na
// verificação. É o único caminho do merge para o agente: o `harness guard` recusa o
// `gh pr merge` direto. Cada condição é conferida agora, com o PR consultado no GitHub, e
// qualquer uma que falhe para o merge, com o motivo.

export const MERGE_USAGE = 'uso: harness merge <card> [--dry-run]';

// As condições, cada uma com `ok` e o texto. Função pura: o comando junta o resto.
// `changedSinceVerified` são os arquivos que mudaram do commit verificado até o PR (null se
// não deu para saber); `ciMissing` diz que o CI ainda deve aparecer no PR; `localVerification` é a Verificação rodada aqui, numa correção sem CI.
export function mergeChecks({ card, mode, pr, slice, params, cardOnBranch, changedSinceVerified, ciMissing = false, localVerification }) {
  const checks = [];
  const add = (ok, text) => checks.push({ ok, text });
  if (mode.mode !== 'piloto') {
    add(false, `modo guiado${mode.blocked ? ` (${mode.blocked})` : ''}: o merge é do dono`);
    return checks;
  }
  add(true, 'modo piloto');
  if (card.tipo === 'release') add(false, 'o release (integração para a estável) é sempre do dono');
  if (card.repos.length > 1) add(false, 'card em mais de um repositório: o merge é do dono');
  if (!pr) {
    add(false, 'nenhum PR aberto da branch (ou o gh não respondeu)');
    return checks;
  }
  add(pr.state === 'OPEN', pr.state === 'OPEN' ? `PR #${pr.number} aberto` : `o PR #${pr.number} não está aberto (${pr.state})`);
  add(pr.baseRefName === params.integration, pr.baseRefName === params.integration ? `PR para a integração (${params.integration})` : `o PR vai para ${pr.baseRefName}, e não para a integração (${params.integration})`);
  if (pr.mergeable === 'MERGEABLE') add(true, 'sem conflito com a integração');
  else if (pr.mergeable === 'CONFLICTING') add(false, 'conflito com a integração: traga-a para a branch por merge e verifique de novo');
  else add(false, 'o GitHub ainda não calculou se o PR tem conflito: tente de novo em instantes');

  const ci = ciSummary(pr.statusCheckRollup);
  if (ci === 'ok') add(true, 'CI verde');
  else if (ci === 'falhou') add(false, 'o CI do PR falhou');
  else if (ci === 'rodando') add(false, 'o CI do PR ainda está rodando');
  else if (ciMissing) add(false, 'o CI do PR ainda não apareceu (o projeto tem workflows, e o PR acabou de mudar): espere um minuto e rode de novo');

  const pendencias = slice?.pendencias ?? { owner: 0, agent: 0 };
  if (pendencias.owner > 0) add(false, `${pendencias.owner} pergunta(s) aberta(s) para o dono no pendencias.md`);
  if (pendencias.agent > 0) add(false, `${pendencias.agent} pedido(s) do dono em aberto no pendencias.md`);
  add(cardOnBranch?.coluna === 'feito', cardOnBranch?.coluna === 'feito' ? 'card com coluna: feito na branch' : 'o card na branch ainda não tem coluna: feito (o card vira Feito pelo próprio PR)');

  if (card.tipo === 'correcao') {
    if (ci === null && !ciMissing) {
      if (!localVerification) add(false, 'sem CI: falta rodar a Verificação do projeto');
      else add(localVerification.ok, localVerification.ok ? 'sem CI: a Verificação do projeto passou aqui' : `sem CI: a Verificação do projeto falhou (${localVerification.failed})`);
    }
    return checks;
  }

  const verification = slice?.lastVerification;
  if (verification?.result !== 'aprovado') add(false, verification ? `a última verificação (${verification.file}) não está APROVADO` : 'a fatia não tem verificação');
  else add(true, `${verification.file} APROVADO${ci === null && !ciMissing ? ' (sem CI: vale a regressão do verificador)' : ''}`);
  if (slice?.planChanged) add(false, 'o plano mudou depois da aprovação, fora das Emendas');
  if (slice?.pendingAmendments.length > 0) add(false, `emenda sem aprovação: ${slice.pendingAmendments.join(', ')}`);
  if (verification?.result === 'aprovado') {
    if (!verification.commit) add(false, 'a verificação não diz o commit verificado (- **Commit:**)');
    else if (changedSinceVerified === null || changedSinceVerified === undefined) add(false, `não achei o commit verificado (${verification.commit}) nesta máquina: dê git fetch`);
    else {
      const code = changedSinceVerified.filter((file) => file !== HARNESS_DIR && !file.startsWith(`${HARNESS_DIR}/`));
      add(code.length === 0, code.length === 0 ? `nenhum código mudou depois do commit verificado (${verification.commit})` : `o código mudou depois do commit verificado (${verification.commit}): ${code.join(', ')}. Rode uma verificação nova`);
    }
  }
  return checks;
}

// Logo depois do push, o PR ainda não tem nenhum check, e isso não é o mesmo que não ter CI. Com um
// workflow que roda em push ou PR, espera o CI aparecer; passado o prazo, ele não roda neste PR.
const CI_APPEARS_MS = 3 * 60_000;

export function ciStillMissing({ pr, workflows, now = Date.now() }) {
  if (!pr || ciSummary(pr.statusCheckRollup) !== null) return false;
  if (!workflows.some((text) => /\b(push|pull_request|pull_request_target)\b/.test(text ?? ''))) return false;
  const updated = Date.parse(pr.updatedAt ?? '');
  return Number.isNaN(updated) || now - updated < CI_APPEARS_MS;
}

function workflowsAt(git, ref) {
  const folder = '.github/workflows';
  return (git?.listFiles(ref, folder) ?? []).filter((name) => /\.ya?ml$/.test(name)).map((name) => git.readFile(ref, `${folder}/${name}`));
}

export function mergeCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, 'dry-run': { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1 || !/^\d+$/.test(positionals[0])) throw new Error(MERGE_USAGE);
  const project = openProject(values.repo);
  const card = findCard(project, Number(positionals[0]));
  const mode = autonomyOf(card, project.params, project.layout);
  const located = locateSlice(project, card);
  if (!located.branch) throw new Error(`#${card.id} não tem branch: não há o que mergear`);
  const git = located.repo.git;
  const slice = located.source ? readSlice(located.source) : null;
  const pr = mode.mode === 'piloto' ? viewPullRequest(located.repo.dir, located.branch) : null;
  const head = pr?.headRefOid ?? located.branch;
  const cardText = git?.readFile(head, card.cardFile) ?? null;
  const commit = slice?.lastVerification?.commit;
  const input = {
    card,
    mode,
    pr,
    slice,
    params: project.params,
    cardOnBranch: cardText ? parseFrontMatter(cardText).data : null,
    changedSinceVerified: commit && git ? git.changedFiles(commit, head) : null,
    ciMissing: ciStillMissing({ pr, workflows: workflowsAt(git, head) }),
  };
  let checks = mergeChecks(input);
  // Correção sem CI: a Verificação do projeto roda aqui, e só quando o resto já passou.
  if (card.tipo === 'correcao' && pr && ciSummary(pr.statusCheckRollup) === null && checks.every((check) => check.ok || check.text.startsWith('sem CI'))) {
    checks = mergeChecks({ ...input, localVerification: runVerification(project, located) });
  }

  console.log(`Merge do #${card.id} (${located.branch}):`);
  for (const check of checks) console.log(`  ${check.ok ? 'ok   ' : 'falta'} ${check.text}`);
  if (checks.some((check) => !check.ok)) {
    console.log('\nNão mergeei. Resolva o que falta e rode de novo; o que for decisão do dono vai para o pendencias.md.');
    return 1;
  }
  if (values['dry-run']) {
    console.log('\nTudo certo para o merge. Nada foi feito (--dry-run).');
    return 0;
  }
  // Só o commit conferido: se a branch mudou de lá para cá, o GitHub recusa.
  execFileSync('gh', ['pr', 'merge', String(pr.number), '--squash', '--match-head-commit', pr.headRefOid], { cwd: located.repo.dir, stdio: 'inherit' });
  console.log(`\nMergeado na ${project.params.integration}. A checklist manual que sobrou vai para o teste do release. Depois: harness prune apaga o worktree e a branch.`);
  return 0;
}

function runVerification(project, located) {
  if (!located.worktree) return { ok: false, failed: 'sem o worktree da correção nesta máquina' };
  const file = projectFileFor(project.layout, located.worktree);
  const commands = verificationCommands(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
  if (commands.length === 0) return { ok: false, failed: `o ${path.basename(file)} não tem comandos na seção Verificação` };
  const shell = findShell();
  for (const command of commands) {
    process.stderr.write(`rodando: ${command}\n`);
    if (runCommand(command, located.worktree, shell).exit !== 0) return { ok: false, failed: command };
  }
  return { ok: true };
}
