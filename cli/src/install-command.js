import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { HARNESS_DIR, layoutOf } from './layout.js';
import { parseArgs } from 'node:util';
import {
  applyInstall,
  dirtyTouched,
  findRepos,
  HARNESS_ROOT,
  harnessVersion,
  MANIFEST,
  planInstall,
  readManifest,
  readRegistry,
  register,
} from './install.js';
import { formatNews, harnessChanges, updateHints } from './news.js';
import { applySetup, planSetup, setupDrift, userHome } from './setup.js';

const OPTIONS = {
  repo: { type: 'string', default: process.cwd() },
  'dry-run': { type: 'boolean', default: false },
  force: { type: 'boolean', default: false },
};

export function install(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...OPTIONS, silent: { type: 'boolean', default: false }, workspace: { type: 'boolean', default: false }, repos: { type: 'string' } },
  });
  const target = path.resolve(positionals[0] ?? values.repo);
  return run(target, 'install', values) ? 0 : 1;
}

export function update(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...OPTIONS, all: { type: 'boolean', default: false } },
  });
  if (!values.all) return run(path.resolve(positionals[0] ?? values.repo), 'update', values) ? 0 : 1;

  const projects = readRegistry();
  if (projects.length === 0) {
    console.log('Nenhum projeto registrado ainda. Cada `harness install` ou `harness update` registra o projeto.');
    return 0;
  }
  let ok = true;
  for (const project of projects) {
    ok = run(project, 'update', values) && ok;
    console.log('');
  }
  return ok ? 0 : 1;
}

function run(target, mode, { 'dry-run': dryRun, force, silent = false, workspace = false, repos: repoList }) {
  const harness = harnessVersion();
  const layout = fs.existsSync(target) ? layoutOf(target) : null;
  const shared = workspace || Boolean(layout?.workspace);
  const quiet = !shared && (silent || Boolean(layout?.silent));
  const repos = repoList ? repoList.split(',').map((name) => name.trim()).filter(Boolean) : undefined;
  console.log(`Harness ${harness.commit} → ${target}${shared ? ' (workspace)' : quiet ? ' (modo silencioso)' : ''}`);
  const refusal = refuse(target, mode, { silent, workspace, force }) ?? (workspace ? refuseWorkspace(target, repos) : null);
  if (refusal) {
    console.log(`  ${refusal}`);
    return false;
  }
  if (harness.dirty) console.log('  Aviso: o template do Harness tem mudanças sem commit; o projeto recebe a versão do disco.');
  const installed = mode === 'update' ? readManifest(target) : null;
  if (installed?.harness && installed.harness !== harness.commit) {
    const news = formatNews(harnessChanges(installed.harness, HARNESS_ROOT), { since: installed.updated_at });
    if (news) console.log(`${news}\n`);
  }

  const plan = planInstall(target, { force, silent: quiet, workspace: shared, repos });
  const dirty = dryRun || force ? [] : dirtyTouched(plan);
  if (dirty.length > 0) {
    console.log('  Parei: estes arquivos têm mudança sem commit e seriam mexidos pela atualização.');
    for (const file of dirty) console.log(`    - ${file}`);
    console.log('  Commite ou descarte essas mudanças e rode de novo (ou use --force).');
    return false;
  }

  printPlan(plan);
  const changed = plan.actions.some((item) => !['igual', 'manter'].includes(item.action));
  const hints = mode === 'update' ? updateHints(plan.actions) : [];
  if (dryRun) {
    if (hints.length > 0) console.log(`\nDepois de atualizar:\n${hints.map((hint) => `  - ${hint}`).join('\n')}`);
    console.log('\nNada foi alterado (--dry-run).');
    return true;
  }
  const repo = applyInstall(plan, { harness });
  if (repo) console.log(`  ${repo}`);
  register(target);
  if (hints.length > 0) console.log(`\nO que fazer agora:\n${hints.map((hint) => `  - ${hint}`).join('\n')}`);
  console.log(`\n${nextStep(mode, changed, harness, plan)}`);
  if (setupDrift().length > 0) console.log('Aviso: os arquivos do Harness nesta máquina (a skill install-harness) estão atrás; rode `harness setup`.');
  return true;
}

export function setup(args) {
  const { values } = parseArgs({ args, options: { 'dry-run': { type: 'boolean', default: false } } });
  const plan = planSetup();
  console.log(`Harness → ${userHome()}`);
  for (const item of plan) console.log(`  ${item.action.padEnd(10)} ${item.file}`);
  if (values['dry-run']) {
    console.log('\nNada foi alterado (--dry-run).');
    return 0;
  }
  applySetup(plan);
  console.log(
    [
      '',
      'Pronto. Em qualquer pasta, peça ao agente "instala o Harness aqui" (ou /install-harness).',
      'Numa sessão do agente que já estava aberta, a skill aparece na próxima sessão.',
    ].join('\n'),
  );
  return 0;
}

function refuse(target, mode, { silent, workspace, force }) {
  if (!fs.existsSync(target)) return 'Esta pasta não existe.';
  if (path.resolve(target) === path.resolve(HARNESS_ROOT)) return 'Esta é a pasta do próprio Harness: o alvo tem de ser um projeto.';
  const installed = readManifest(target) !== null || fs.existsSync(path.join(target, 'docs', 'workflow.md'));
  if (mode === 'install' && readManifest(target)) return 'O Harness já está instalado aqui. Para trazer a versão nova, use `harness update`.';
  if (mode === 'install' && installed) return 'O Harness já está instalado aqui, no formato antigo. Use `harness update`, que migra para a `.harness/`.';
  if (mode === 'update' && !installed) return 'O Harness não está instalado aqui. Use `harness install`.';
  if (mode === 'install' && !silent && !workspace && !force && !isGitRepo(target)) return notARepo(target);
  if (silent && !isGitRepo(target)) return 'O modo silencioso esconde o Harness do git do projeto: a pasta precisa ser um repositório git.';
  if (silent && tracksHarness(target)) return 'O git deste projeto já acompanha a `.harness/`: o modo silencioso é para um repositório onde o Harness não pode aparecer.';
  return null;
}

// Fora de um repositório, só o workspace instala: o modo normal vive no git do projeto.
function notARepo(target) {
  const repos = findRepos(target);
  if (repos.length > 0) return `Esta pasta não é um repositório git, mas tem repositórios dentro (${repos.join(', ')}). Para um quadro que cuide deles, use --workspace; para um só, rode o install dentro dele. Se é isso mesmo, --force.`;
  return 'Esta pasta não é um repositório git. Rode `git init` antes, ou instale dentro do repositório do projeto. Se é isso mesmo, --force.';
}

// O workspace fica acima dos repositórios: ele mesmo não pode ser um, e precisa ter algum.
function refuseWorkspace(target, repos) {
  if (isGitRepo(target)) return 'Esta pasta é um repositório git: o workspace é a pasta acima dos repositórios. Para usar num repositório só, use --silent.';
  const list = repos ?? findRepos(target);
  if (list.length === 0) return 'Nenhuma subpasta desta pasta é um repositório git: o workspace é a pasta que tem os repositórios dentro (ou diga quais com --repos a,b).';
  const missing = list.filter((name) => !fs.existsSync(path.join(target, name, '.git')));
  if (missing.length > 0) return `Não são repositórios git: ${missing.join(', ')}.`;
  return null;
}

function isGitRepo(dir) {
  try {
    execFileSync('git', ['-C', dir, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function tracksHarness(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'ls-files', '--', HARNESS_DIR], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
  } catch {
    return false;
  }
}

const ORDER = ['mover', 'criar', 'atualizar', 'acrescentar', 'remover', 'manter', 'igual'];

function printPlan(plan) {
  const shown = plan.actions
    .filter((item) => item.action !== 'igual')
    .sort((a, b) => ORDER.indexOf(a.action) - ORDER.indexOf(b.action) || a.file.localeCompare(b.file));
  for (const item of shown) {
    const layer = item.layer === 'core' ? 'core' : 'projeto';
    console.log(`  ${layer.padEnd(8)} ${item.action.padEnd(12)} ${item.file}${item.note ? `  (${item.note})` : ''}`);
  }
  const counts = ORDER.map((action) => [action, plan.actions.filter((item) => item.action === action).length])
    .filter(([, count]) => count > 0)
    .map(([action, count]) => `${count} ${action}`);
  console.log(`  ${counts.join(' · ')}`);
}

function nextStep(mode, changed, harness, plan) {
  if (mode === 'install') {
    return [
      plan.silent
        ? 'Modo silencioso: nada disto aparece no `git status` do projeto. A `.harness/` tem o próprio git; commite lá (`git -C .harness ...`).'
        : null,
      plan.workspace
        ? 'Workspace: os repositórios da lista ficam intocados, e os worktrees das fatias ficam em .worktrees/, nesta pasta. A `.harness/` tem o próprio git; commite lá (`git -C .harness ...`). Abra as sessões do agente nesta pasta, não dentro de um repositório.'
        : null,
      'Próximo passo: abra uma sessão do agente neste projeto e peça para adotar o Harness.',
      'Ele preenche os marcadores <...> do .harness/project.md, do .harness/harness.yml e do .harness/architecture.md a partir do código e pergunta o que não der para deduzir.',
    ]
      .filter(Boolean)
      .join('\n');
  }
  if (!changed) return 'Já está em dia com o Harness.';
  if (plan.ownRepo) return `Próximo passo: commite na .harness/, que tem o próprio git: \`git -C .harness add -A\` e \`git -C .harness commit -m "chore(harness): atualiza para ${harness.commit}"\`.`;
  const moved = plan.actions.some((item) => item.action === 'mover');
  return [
    moved ? 'O projeto passou para a `.harness/`: o quadro, os planos, o harness.yml e o AGENTS.md (agora .harness/project.md) mudaram de lugar. Fatia aberta tem o plano em docs/plans/ na branch dela: depois de trazer a integração para a branch, mova a pasta com `git mv docs/plans/<id>-<slug> .harness/plans/`.' : null,
    `Próximo passo: revise com \`git status\` e \`git diff\` e commite tudo (\`git add -A\`) como \`chore(harness): atualiza para ${harness.commit}\` (inclua o ${MANIFEST}).`,
  ]
    .filter(Boolean)
    .join('\n');
}
