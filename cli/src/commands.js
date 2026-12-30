import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, loadBoard, locateSlice, openProject } from './board.js';
import { formatBoard, startOrder } from './format.js';
import { CONFIG_FILE, configKeys } from './config.js';
import { createGit } from './git.js';
import { checkEpic, readEpics } from './epics.js';
import { harnessHistory } from './layout.js';
import { checkPlan } from './plan-check.js';
import { formatGuide, guide } from './guide.js';
import { nextRound } from './rounds.js';
import { formatPrune, prune } from './prune.js';
import { checkEpicEdit } from './epic-edit.js';

export const USAGE = `Uso: harness <comando> [opções]

Não sabe por onde começar? Rode \`harness next\`, ou peça no chat do agente: "e agora?".

Comandos:
  next                           Diz onde o projeto está e o que fazer agora.
  setup                          Prepara esta máquina (uma vez, depois do npm link): a skill install-harness.
  install [pasta]                Instala o Harness num projeto.
  update [pasta] [--all]         Traz a versão nova do Harness; --all atualiza todos os projetos registrados.
  status                         Mostra o quadro com as colunas calculadas. Não altera nada.
  web                            Abre a página do quadro no navegador (só lê; --port, --no-open).
  config                         Mostra a configuração do projeto (harness.yml) e de onde vem cada valor.
  check-plan <card | plan.md>    Confere a forma do plano pelo modelo antes da crítica.
  check-epic <slug> [--edit]     Confere a forma do épico (a spec) e, quebrado, se todo requisito tem card. --edit confere uma mudança
                                 (/edit-epic) contra o último commit: cards em andamento e feitos intocados, feitos citados.
  round <card> <critique|verification> [--amendment E1]
                                 Diz o caminho do próximo arquivo de rodada da fatia.
  approve <card> [--amendment E1] Registra a aprovação do dono: o plano (com a data e o hash) ou uma emenda.
  approve <card> --auto          Modo piloto: o agente aprova o plano com a crítica aprovada e sem decisão irreversível.
  move <card> <coluna>           Muda a coluna de um card sem branch (ideias, backlog, start, descartado).
  move --epic <slug> start       Libera o épico: os cards dele no Backlog vão para o Start.
  merge <card> [--dry-run]       Modo piloto: mergeia na integração o PR que passou na verificação, depois de conferir cada condição.
  risk <card> [--write]          Card pequeno (sem plano nem crítica) ou fatia, por uma regra fixa; --write grava o tamanho no card.
  run [--max N] [--model M] [--effort E]
                                 O ciclo do tech lead, um card por sessão nova do Claude Code (claude -p), até nada andar sem o dono.
  release-test [<card> --write]  Modo piloto: o teste do release (itens M e decisões do piloto dos cards ainda fora da estável);
                                 com o card de release e --write, grava no card, guardando o que o dono já marcou.
  prune [--dry-run]              Apaga o worktree e a branch (local e remota) dos cards com PR mergeado, depois de o gh confirmar.
  prompt [nome] [texto]          O texto de um comando ou agente do Harness, para usar fora do Claude Code (Codex, Cursor, sessão nova).
  guard                          As travas: o hook do Claude Code que recusa o merge do PR, o push forçado, o rebase,
                                 a mudança no plano aprovado e, no modo silencioso, o Harness no git do time.
  baseline <card>                Roda a Verificação do .harness/project.md no worktree antes da primeira mudança e grava o baseline.md.
  regression <card>              Roda a Verificação de novo e compara com o baseline: acusa só o que piorou.
  issues [search <termos>]       A memória de erros de todos os projetos (~/.harness/issues.md): o índice ou as entradas que batem.
  issues add "Título" --signature "..." --cause "..." --solution "..." [--tags a,b]
                                 Registra um erro resolvido, com a assinatura (trecho literal da mensagem).
  usage [card]                   O consumo de tokens por fatia e a média, para comparar; sem card, todas.
  usage <card> --add <papel> --tokens N [--tools N] [--duration 3m10s] [--file <arquivo>] [--agent <id>]
                                 Anota uma chamada de subagente no usage.md da fatia, com o modelo e o esforço lidos da transcrição do agente.

Opções:
  --repo <pasta>   Pasta do projeto (padrão: a pasta atual)
  --json           Saída em JSON (next, status, config, check-plan, check-epic, usage, prune e issues)
  --no-gh          Não consulta os PRs no GitHub (status)
  --dry-run        Mostra o que install, update, merge e prune fariam, sem mudar nada
  --force          install e update: sobrescrevem o core alterado no projeto e ignoram mudanças sem commit`;

const REPO = { repo: { type: 'string', default: process.cwd() } };

export function status(args) {
  const { values } = parseArgs({
    args,
    options: { ...REPO, json: { type: 'boolean', default: false }, 'no-gh': { type: 'boolean', default: false } },
  });
  const board = loadBoard(values.repo, { useGitHub: !values['no-gh'] });
  if (values.json) {
    const start = startOrder(board.cards.filter((card) => card.column === 'start')).map((card) => card.id);
    console.log(JSON.stringify({ ...board, startOrder: start }, null, 2));
  } else {
    console.log(formatBoard(board));
  }
  return 0;
}

export function next(args) {
  const { values } = parseArgs({
    args,
    options: { ...REPO, json: { type: 'boolean', default: false }, 'no-gh': { type: 'boolean', default: false } },
  });
  const result = guide(values.repo, { useGitHub: !values['no-gh'] });
  console.log(values.json ? JSON.stringify(result, null, 2) : formatGuide(result));
  return 0;
}

export function config(args) {
  const { values } = parseArgs({ args, options: { ...REPO, json: { type: 'boolean', default: false } } });
  const { root, layout, config: loaded } = openProject(values.repo);
  const mode = layout.legacy
    ? 'normal, formato antigo (docs/): rode harness update para migrar'
    : layout.workspace
      ? `workspace (${layout.repos.join(', ')}), com as regras do modo silencioso`
      : layout.silent
        ? 'silencioso'
        : 'normal';
  if (values.json) {
    console.log(JSON.stringify({ ...loaded, mode: layout.workspace ? 'workspace' : layout.silent ? 'silent' : 'normal', legacy: layout.legacy }, null, 2));
    return 0;
  }
  const rows = configKeys().map(({ key, name }) => {
    const value = loaded.params[name] ?? '(vazio)';
    return `  ${key.padEnd(20)} ${String(value).padEnd(14)} ${loaded.sources[name]}`;
  });
  const lines = [`Configuração de ${root}`, `Modo: ${mode}`, '', `  ${'chave'.padEnd(20)} ${'valor'.padEnd(14)} de onde vem`, ...rows];
  if (loaded.warnings.length > 0) lines.push('', 'Avisos', ...loaded.warnings.map((warning) => `  - ${warning}`));
  const file = path.join(root, layout.config);
  const hint = fs.existsSync(file)
    ? `Para mudar, edite ${file}.`
    : `Para mudar, crie ${file} a partir do template/project/.harness/harness.yml do Harness.`;
  lines.push('', hint);
  console.log(lines.join('\n'));
  return 0;
}

export function checkPlanCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...REPO, json: { type: 'boolean', default: false } },
  });
  const target = single(positionals, 'check-plan precisa de um card ou do caminho de um plan.md');
  const { plan, label, fileInfo } = /^\d+$/.test(target) ? planOfCard(values.repo, Number(target)) : planAtPath(target);
  const result = checkPlan(plan, { fileInfo });

  if (values.json) {
    console.log(JSON.stringify({ plan: label, ...result }, null, 2));
  } else {
    console.log(formatCheck(label, result));
  }
  return result.errors.length > 0 ? 1 : 0;
}

export function checkEpicCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...REPO, json: { type: 'boolean', default: false }, edit: { type: 'boolean', default: false } },
  });
  const slug = single(positionals, 'check-epic precisa do slug de um épico');
  const project = openProject(values.repo);
  const epic = readEpics(project.root).find((candidate) => candidate.slug === slug);
  if (!epic) throw new Error(`o épico "${slug}" não existe em ${project.layout.epics}`);
  const result = checkEpic(epic, project.cards);
  // --edit: as regras de mudar um épico que já tem cards (/edit-epic), contra o último commit.
  if (values.edit) {
    const edit = checkEpicEdit(epicEditInput(project, slug));
    result.errors.push(...edit.errors);
    result.warnings.push(...edit.warnings);
  }
  if (values.json) {
    console.log(JSON.stringify({ epic: epic.file, status: epic.status, ...result }, null, 2));
  } else {
    console.log(formatCheck(`${epic.file} (${epic.status ?? 'sem status'})`, result, 'corrija antes de seguir'));
  }
  return result.errors.length > 0 ? 1 : 0;
}

export function round(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { ...REPO, amendment: { type: 'string' } },
  });
  if (positionals.length !== 2 || !/^\d+$/.test(positionals[0])) {
    throw new Error('uso: harness round <card> <critique|verification> [--amendment E1]');
  }
  const [id, kind] = positionals;
  const { slice } = sliceOfCard(values.repo, Number(id));
  console.log(slice.pathOf(nextRound(slice.source.list(), kind, values.amendment ?? null)));
  return 0;
}

function planOfCard(repo, id) {
  const { project, slice } = sliceOfCard(repo, id);
  const plan = slice.source.read('plan.md');
  if (plan === null) throw new Error(`a fatia de #${id} ainda não tem plan.md (${slice.pathOf('plan.md')})`);
  const fileInfo = slice.worktree
    ? fileInfoFromDisk(slice.worktree)
    : (file) => linesOf(slice.repo.git.readFile(slice.branch, file));
  return { plan, label: slice.pathOf('plan.md'), fileInfo };
}

function planAtPath(file) {
  const plan = fs.readFileSync(file, 'utf8');
  const root = createGit(path.dirname(path.resolve(file))).topLevel();
  return { plan, label: path.resolve(file), fileInfo: fileInfoFromDisk(root) };
}

function sliceOfCard(repo, id) {
  const project = openProject(repo);
  const card = findCard(project, id);
  const slice = locateSlice(project, card);
  if (!slice.source) throw new Error(`o card #${id} não tem branch de fatia ou de correção`);
  return { project, card, slice };
}

function fileInfoFromDisk(root) {
  return (file) => {
    try {
      return linesOf(fs.readFileSync(path.join(root, file), 'utf8'));
    } catch {
      return null;
    }
  };
}

function linesOf(text) {
  if (text === null) return null;
  return { lines: text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0) };
}

function single(positionals, message) {
  if (positionals.length !== 1) throw new Error(message);
  return positionals[0];
}

function formatCheck(label, { errors, warnings }, fix = 'corrija antes da crítica') {
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const lines = [`${label}: ${plural(errors.length, 'erro', 'erros')}, ${plural(warnings.length, 'aviso', 'avisos')}`];
  if (errors.length > 0) lines.push('', `Erros (${fix})`, ...errors.map((error) => `  - ${error}`));
  if (warnings.length > 0) lines.push('', 'Avisos', ...warnings.map((warning) => `  - ${warning}`));
  return lines.join('\n');
}

export function pruneCommand(args) {
  const { values } = parseArgs({ args, options: { ...REPO, 'dry-run': { type: 'boolean', default: false }, json: { type: 'boolean', default: false } } });
  const result = prune(values.repo, { dryRun: values['dry-run'] });
  console.log(values.json ? JSON.stringify(result, null, 2) : formatPrune(result));
  return result.results.some((entry) => entry.kept) ? 1 : 0;
}

// O épico e os cards no último commit da integração (ou, no modo silencioso, da `.harness/`) e
// agora, para o check-epic --edit.
function epicEditInput(project, slug) {
  const history = harnessHistory(project.layout);
  const file = `${project.layout.epics}/${slug}.md`;
  const before = history.readFile(file);
  const current = path.join(project.root, file);
  const after = fs.existsSync(current) ? fs.readFileSync(current, 'utf8') : null;
  const cardsDir = project.layout.cards;
  const dir = path.join(project.root, cardsDir);
  const names = new Set([...history.listFiles(cardsDir), ...(fs.existsSync(dir) ? fs.readdirSync(dir) : [])]);
  const cards = [...names]
    .filter((name) => /^\d+-.+\.md$/.test(name))
    .map((name) => {
      const id = Number(name.split('-')[0]);
      const onDisk = path.join(dir, name);
      const card = project.cards.find((candidate) => candidate.id === id);
      return {
        id,
        before: history.readFile(`${cardsDir}/${name}`),
        after: fs.existsSync(onDisk) ? fs.readFileSync(onDisk, 'utf8') : null,
        branch: card ? Boolean(locateSlice(project, card).branch) : false,
      };
    });
  return { slug, before, after, cards };
}
