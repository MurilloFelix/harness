import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadBoard } from './board.js';
import { epicDone } from './epics.js';
import { HARNESS_ROOT, readManifest } from './install.js';
import { layoutOf, projectDir } from './layout.js';

// O que fazer agora, para quem nunca usou o Harness ou volta depois de um tempo. Para no
// primeiro estágio que ainda não foi cumprido (repositório, instalação, adoção) e, com o
// projeto pronto, lê o quadro.

// Os arquivos com marcadores <...> do modelo: o caminho no projeto e o do modelo do Harness.
const ADOPTION_FILES = [
  [(layout) => layout.project, '.harness/project.md'],
  [(layout) => layout.config, '.harness/harness.yml'],
  [(layout) => `${layout.base}/architecture.md`, '.harness/architecture.md'],
];
const NOT_MARKERS = new Set(['<id>', '<slug>', '<prefixo>']);

export const OWNER_ACTIONS = {
  plano: (card) =>
    `aprovar o plano: leia *Decisões para o dono* e *Inferências* e diga "aprovo o plano do #${card.id}", ou o que quer mudar`,
  decisao: (card) => `responder as perguntas de *Para o dono*${card.detail ? ` (${card.detail})` : ''}: pode ser aqui no chat`,
  emenda: (card) => `aprovar ou recusar a emenda ${card.detail}: diga "aprovo a ${card.detail} do #${card.id}" ou o que não serve`,
  teste: () => 'testar os itens M da checklist e dizer o que passou e o que falhou (ou marcar [x] no arquivo)',
  merge: () => 'revisar o PR e fazer o merge (squash) no GitHub',
  tela: (card) => `ajustar a tela com o agente: rode /tela ${card.id} e diga o que muda; quando gostar, diga "ficou bom"`,
  release: () => 'conferir o PR de release e fazer o merge (merge commit) no GitHub',
  'teste-release': (card) =>
    `testar o release: marcar [x] no *Teste do release* e nas *Decisões do piloto* do card (${card.detail ?? 'itens abertos'}) e escrever "Falhou: ..." no que falhar; depois, o merge do PR de release (merge commit) no GitHub`,
};

// Um motivo que esta versão não conhece (de uma coluna nova) não derruba o guia.
const ownerAction = (card) => (OWNER_ACTIONS[card.reason] ?? (() => 'ver o card no quadro'))(card);

export function guide(dir, { useGitHub = true, templateRoot = path.join(HARNESS_ROOT, 'template') } = {}) {
  // O workspace não é um repositório: os repositórios ficam dentro dele.
  const start = projectDir(dir);
  if (layoutOf(start).workspace) return projectStage(start, { useGitHub, templateRoot });
  if (!isGitRepo(dir)) {
    return {
      where: 'Esta pasta ainda não é um repositório git.',
      now: ['Criar o repositório: peça "cria o repositório git aqui" (git init).', 'Depois, instalar o Harness: "instala o Harness aqui".'],
      also: [],
    };
  }
  return projectStage(mainWorktree(start), { useGitHub, templateRoot });
}

function projectStage(root, { useGitHub, templateRoot }) {
  if (!readManifest(root) && !fs.existsSync(path.join(root, layoutOf(root).workflow))) {
    return {
      where: 'O Harness não está instalado neste projeto.',
      now: ['Instalar: peça "instala o Harness aqui" (/install-harness). A skill mostra o que vai criar e já emenda na adoção.'],
      also: [],
    };
  }
  const pending = pendingAdoption(root, path.join(templateRoot, 'project'));
  if (pending.length > 0) {
    return {
      where: 'O Harness está instalado, mas ainda não foi adaptado a este projeto.',
      now: [`Adotar: rode o /adopt. Falta preencher ${pending.map(({ file, count }) => `${file} (${count})`).join(', ')}.`],
      also: [],
    };
  }
  return fromBoard(loadBoard(root, { useGitHub }));
}

// Os cards de fatia de um épico quebrado que ainda não começou: nenhum card dele tem branch ou
// está feito. É aí que o dono escolhe entre liberar um a um e o /plan-epic.
function epicToStart(epic, cards) {
  if (epic.status !== 'quebrado') return [];
  const own = cards.filter((card) => card.epico === epic.slug && card.column !== 'descartado');
  if (own.some((card) => card.branch || card.column === 'feito')) return [];
  return own.filter((card) => card.tipo === 'fatia').sort((a, b) => a.id - b.id);
}

export function fromBoard(board) {
  const by = (column) => board.cards.filter((card) => card.column === column);
  const owner = by('dono');
  const agent = by('agente');
  const start = by('start');
  const blocked = by('bloqueado');
  const waiting = [...by('backlog'), ...by('ideias')];
  const { tracks, openPlans } = board.capacity;
  const queue = board.capacity.ownerQueue ?? { used: 0, limit: Infinity };
  // Implementar precisa de trilha livre e da fila do dono abaixo do limite: com ela cheia,
  // começar mais uma só aumenta o que espera você testar.
  const canImplement = tracks.used < tracks.limit && queue.used < queue.limit;
  const now = [];
  const also = [];

  for (const card of owner) now.push(`#${card.id} ${card.titulo}: ${ownerAction(card)}.${where(card)}`);

  const pullable = start.filter((card) =>
    card.tipo === 'fatia' ? openPlans.used < openPlans.limit : card.tipo === 'correcao' ? canImplement : true,
  );
  const moving = agent.filter((card) => card.detail !== 'esperando trilha' || canImplement);
  if (moving.length > 0 || pullable.length > 0) {
    const ids = [...moving, ...pullable].map((card) => `#${card.id}`).join(', ');
    now.push(`Rodar o /cycle (ou dizer "segue"): o tech lead avança ${ids} e para no que for seu.`);
  }
  const parked = agent.filter((card) => !moving.includes(card));
  if (parked.length > 0) {
    const why = tracks.used < tracks.limit ? `a fila do que espera você testar ou mergear está cheia (${queue.used}/${queue.limit})` : `esperando uma trilha livre (${tracks.used}/${tracks.limit} ocupadas)`;
    also.push(`${parked.map((card) => `#${card.id}`).join(', ')}: plano aprovado, ${why}.`);
  }
  for (const card of blocked) also.push(`#${card.id} ${card.titulo}: ${card.detail}.`);
  if (start.length > pullable.length) also.push(`No Start, esperando vaga de plano ou trilha: ${start.filter((card) => !pullable.includes(card)).map((card) => `#${card.id}`).join(', ')}.`);

  for (const epic of board.epics ?? []) {
    if (epic.status === 'rascunho') now.push(`Épico "${epic.titulo}" em rascunho: rode o /epic ${epic.slug} para refinar (perguntas e inferências).`);
    if (epic.status === 'refinado') now.push(`Épico "${epic.titulo}" refinado: rode o /breakdown ${epic.slug} para virar cards.`);
    const toStart = epicToStart(epic, board.cards);
    if (toStart.length >= 2) {
      now.push(
        `Épico "${epic.titulo}" pronto para começar (${toStart.length} cards): libere os cards um a um ("libera o #${toStart[0].id}"; cada plano é escrito quando chega a vez dele, o fluxo de sempre) ou rode o /plan-epic ${epic.slug} para planejar todos agora, aprovar os planos em lote e depois o ciclo só implementar.`,
      );
    }
  }
  // Épico concluído fica como está: reescrever o que já foi entregue não ajuda ninguém.
  const legacy = (board.epics ?? []).filter((epic) => epic.status === null && !epicDone(epic, board.cards)).map((epic) => epic.slug);
  if (legacy.length > 0) {
    also.push(`Épico(s) no formato antigo (${legacy.join(', ')}): quando quiser, o /edit-epic reescreve no formato novo, com requisitos, citando os cards já feitos.`);
  }

  if (board.cards.length === 0 && now.length === 0) {
    now.push('O quadro está vazio: rode o /epic e conte o que quer construir. O tech lead transforma isso num épico e depois em cards.');
  } else if (now.length === 0) {
    if (waiting.length > 0) {
      const list = waiting.slice(0, 5).map((card) => `#${card.id} ${card.titulo}`).join('; ');
      now.push(`Nada liberado. Para o tech lead começar um card, diga "libera o #N". No Backlog e em Ideias: ${list}${waiting.length > 5 ? '...' : ''}.`);
    } else {
      now.push('Tudo em dia. Conte o próximo trabalho para virar cards.');
    }
  }
  also.push(...board.warnings);

  return { where: summary(board, { owner, agent, start, blocked }), now, also };
}

export function formatGuide({ where: place, now, also }) {
  const lines = [`Onde está: ${place}`, '', 'Agora'];
  now.forEach((item, index) => lines.push(`  ${index + 1}. ${item}`));
  if (also.length > 0) lines.push('', 'Também', ...also.map((item) => `  - ${item}`));
  return lines.join('\n');
}

// Linhas do modelo com marcador `<...>` que continuam iguais no arquivo do projeto.
export function pendingAdoption(root, projectTemplate) {
  const pending = [];
  const layout = layoutOf(root);
  for (const [localPath, templatePath] of ADOPTION_FILES) {
    const file = localPath(layout);
    const local = readLines(path.join(root, file));
    const template = readLines(path.join(projectTemplate, templatePath));
    if (!local || !template) continue;
    const markers = template.filter((line) => hasMarker(line));
    const remaining = new Set(local.map((line) => line.trim()));
    const count = markers.filter((line) => remaining.has(line.trim())).length;
    if (count > 0) pending.push({ file, count });
  }
  return pending;
}

function hasMarker(line) {
  return [...line.matchAll(/<[^<>\s][^<>]*>/g)].some(([marker]) => !NOT_MARKERS.has(marker));
}

function summary(board, { owner, agent, start, blocked }) {
  if (board.cards.length === 0) return 'Harness pronto, quadro vazio.';
  const parts = [
    [owner.length, 'com você'],
    [agent.length, 'com o agente'],
    [start.length, 'no Start'],
    [blocked.length, 'bloqueado(s)'],
  ]
    .filter(([count]) => count > 0)
    .map(([count, label]) => `${count} ${label}`);
  return parts.length > 0 ? `${parts.join(', ')}.` : 'nada em andamento.';
}

function where(card) {
  const target = card.file ?? card.link;
  return target ? ` (${target})` : '';
}

function isGitRepo(dir) {
  try {
    execFileSync('git', ['-C', dir, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function mainWorktree(dir) {
  const output = execFileSync('git', ['-C', dir, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' });
  return path.normalize(output.split(/\r?\n/)[0].slice('worktree '.length));
}

function readLines(file) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/);
  } catch {
    return null;
  }
}
