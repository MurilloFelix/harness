import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatGuide, fromBoard, guide, pendingAdoption } from '../src/guide.js';
import { applyInstall, planInstall } from '../src/install.js';
import { makeTemp } from './temp.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
const TEMPLATE = fileURLToPath(new URL('../../template', import.meta.url));

function tempDir(t) {
  const dir = makeTemp('harness-guide-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const card = (id, column, extra = {}) => ({ id, titulo: `Card ${id}`, tipo: 'fatia', column, ...extra });
const board = (cards, capacity = {}) => ({
  cards,
  capacity: { tracks: { used: 0, limit: 1 }, openPlans: { used: 0, limit: 2 }, ...capacity },
  warnings: [],
});

test('pasta sem git: criar o repositório e depois instalar', (t) => {
  const { now } = guide(tempDir(t));
  assert.match(now[0], /git init/);
  assert.match(now[1], /instala o Harness/);
});

test('repositório sem Harness: instalar', (t) => {
  const dir = tempDir(t);
  execFileSync('git', ['-C', dir, 'init', '-q']);
  assert.match(guide(dir).now[0], /\/install-harness/);
});

test('recém-instalado: adotar, dizendo o que falta preencher', (t) => {
  const dir = tempDir(t);
  execFileSync('git', ['-C', dir, 'init', '-q']);
  applyInstall(planInstall(dir), { harness: { commit: 'teste' } });
  const result = guide(dir, { useGitHub: false });
  assert.match(result.now[0], /\/adopt/);
  assert.match(result.now[0], /\.harness\/project\.md \(\d+\)/);
  assert.match(result.now[0], /\.harness\/harness\.yml \(1\)/);
});

test('adoção: linhas do modelo com <...> que continuam iguais; <id> e <slug> não contam', (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, '.harness'));
  fs.writeFileSync(path.join(dir, '.harness/project.md'), '# AGENTS\n\ndocs/board/    cards/<id>-<slug>.md\n<1 parágrafo: o que o projeto faz.>\n');
  const templateDir = tempDir(t);
  fs.mkdirSync(path.join(templateDir, '.harness'));
  fs.writeFileSync(path.join(templateDir, '.harness/project.md'), '# AGENTS\n\ndocs/board/    cards/<id>-<slug>.md\n<1 parágrafo: o que o projeto faz.>\n<pasta>  <o que mora nela>\n');
  assert.deepEqual(pendingAdoption(dir, templateDir), [{ file: '.harness/project.md', count: 1 }]);
});

test('épico em rascunho pede o /epic, e refinado pede o /breakdown, mesmo com o quadro vazio', () => {
  const result = fromBoard({
    ...board([]),
    epics: [
      { slug: 'audio', titulo: 'Áudio', status: 'rascunho' },
      { slug: 'video', titulo: 'Vídeo', status: 'refinado' },
      { slug: 'velho', titulo: 'Velho', status: null },
      { slug: 'pronto', titulo: 'Pronto', status: 'quebrado' },
    ],
  });
  assert.deepEqual(result.now, [
    'Épico "Áudio" em rascunho: rode o /epic audio para refinar (perguntas e inferências).',
    'Épico "Vídeo" refinado: rode o /breakdown video para virar cards.',
  ]);
});

test('quadro vazio: contar o que quer construir', () => {
  const result = fromBoard(board([]));
  assert.match(result.now[0], /quadro está vazio: rode o \/epic/);
  assert.equal(result.where, 'Harness pronto, quadro vazio.');
});

test('o que é do dono vem primeiro, com o que fazer e onde', () => {
  const result = fromBoard(
    board([
      card(31, 'dono', { reason: 'plano', file: 'C:/wt/plan.md' }),
      card(32, 'dono', { reason: 'emenda', detail: 'E2' }),
      card(33, 'agente', { detail: 'implementando' }),
    ]),
  );
  assert.match(result.now[0], /^#31 Card 31: aprovar o plano: .*"aprovo o plano do #31".*\(C:\/wt\/plan\.md\)$/);
  assert.match(result.now[1], /"aprovo a E2 do #32"/);
  assert.match(result.now[2], /\/cycle.*#33/);
  assert.equal(result.where, '2 com você, 1 com o agente.');
});

test('Start puxável vira /cycle; sem vaga, fica em Também', () => {
  const free = fromBoard(board([card(40, 'start')]));
  assert.match(free.now[0], /\/cycle.*#40/);
  const full = fromBoard(board([card(40, 'start')], { openPlans: { used: 2, limit: 2 } }));
  assert.ok(!full.now.some((item) => item.includes('/cycle')));
  assert.ok(full.also.some((item) => item.includes('esperando vaga de plano ou trilha: #40')));
});

test('plano aprovado sem trilha livre não manda rodar o ciclo', () => {
  const result = fromBoard(
    board([card(50, 'agente', { detail: 'esperando trilha' })], { tracks: { used: 1, limit: 1 } }),
  );
  assert.ok(!result.now.some((item) => item.includes('/cycle')));
  assert.ok(result.also.some((item) => item.includes('#50: plano aprovado, esperando uma trilha livre (1/1 ocupadas)')));
});

test('trilha livre com a fila do dono cheia: o plano aprovado espera, e diz por quê', () => {
  const result = fromBoard(
    board([card(51, 'agente', { detail: 'esperando trilha' })], { tracks: { used: 0, limit: 1 }, ownerQueue: { used: 3, limit: 3 } }),
  );
  assert.ok(!result.now.some((item) => item.includes('/cycle')));
  assert.ok(result.also.some((item) => item.includes('#51: plano aprovado, a fila do que espera você testar ou mergear está cheia (3/3)')));
});

test('só Ideias e Backlog: dizer "libera o #N"', () => {
  const result = fromBoard(board([card(60, 'backlog'), card(61, 'ideias')]));
  assert.match(result.now[0], /"libera o #N".*#60 Card 60; #61 Card 61/);
});

test('bloqueado e avisos do quadro vão em Também', () => {
  const result = fromBoard({ ...board([card(70, 'bloqueado', { detail: 'espera #69' }), card(69, 'backlog')]), warnings: ['aviso x'] });
  assert.ok(result.also.includes('#70 Card 70: espera #69.'));
  assert.ok(result.also.includes('aviso x'));
});

test('formato: onde está, agora numerado e também', () => {
  const text = formatGuide({ where: 'x.', now: ['a', 'b'], also: ['c'] });
  assert.equal(text, 'Onde está: x.\n\nAgora\n  1. a\n  2. b\n\nTambém\n  - c');
});

test('a CLI: harness next e o help apontam para o guia', (t) => {
  const dir = tempDir(t);
  assert.match(execFileSync('node', [BIN, 'next', '--repo', dir], { encoding: 'utf8' }), /^Onde está: Esta pasta ainda não é um repositório git\./);
  assert.match(execFileSync('node', [BIN], { encoding: 'utf8' }), /Não sabe por onde começar\? Rode `harness next`/);
});

test('o update troca o import antigo e acrescenta o do guia ao CLAUDE.md que já existe, sem mexer no resto', (t) => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '@AGENTS.md\n\nMinhas notas.\n');
  const plan = planInstall(dir, { templateRoot: TEMPLATE });
  const item = plan.actions.find((action) => action.file === 'CLAUDE.md');
  assert.equal(item.action, 'acrescentar');
  applyInstall(plan, { harness: { commit: 'teste' } });
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), '@.harness/project.md\n\nMinhas notas.\n@.harness/guide.md\n');
  assert.equal(planInstall(dir, { templateRoot: TEMPLATE }).actions.find((action) => action.file === 'CLAUDE.md').action, 'igual');
});

test('guia: épico no formato antigo aparece em Também, apontando o /edit-epic', () => {
  const board = { cards: [], epics: [{ slug: 'soundpad', titulo: 'Soundpad', status: null }, { slug: 'hub', titulo: 'Hub', status: 'quebrado' }], capacity: { tracks: { used: 0, limit: 1 }, openPlans: { used: 0, limit: 2 } }, warnings: [] };
  const { also } = fromBoard(board);
  assert.deepEqual(also, ['Épico(s) no formato antigo (soundpad): quando quiser, o /edit-epic reescreve no formato novo, com requisitos, citando os cards já feitos.']);
});

test('guia: épico no formato antigo e concluído não aparece, porque o que já foi entregue fica como está', () => {
  const cards = [
    { id: 1, epico: 'soundpad', column: 'feito' },
    { id: 2, epico: 'soundpad', column: 'descartado' },
    { id: 3, epico: 'remap', column: 'feito' },
    { id: 4, epico: 'remap', column: 'backlog' },
  ];
  const epics = [{ slug: 'soundpad', titulo: 'Soundpad', status: null }, { slug: 'remap', titulo: 'Remap', status: null }, { slug: 'vazio', titulo: 'Vazio', status: null }];
  const board = { cards, epics, capacity: { tracks: { used: 0, limit: 1 }, openPlans: { used: 0, limit: 2 } }, warnings: [] };
  const legacy = fromBoard(board).also.find((line) => line.startsWith('Épico(s) no formato antigo'));
  assert.ok(legacy.startsWith('Épico(s) no formato antigo (remap, vazio):'), legacy);
});

test('épico quebrado que ainda não começou: o /next oferece liberar um a um ou o /plan-epic', () => {
  const epics = [{ slug: 'fontes', titulo: 'Fontes', status: 'quebrado' }];
  const cards = [card(21, 'backlog', { epico: 'fontes' }), card(22, 'backlog', { epico: 'fontes', depende: [21] }), card(23, 'ideias')];
  const offer = fromBoard({ ...board(cards), epics }).now.find((item) => item.includes('/plan-epic'));
  assert.match(offer, /Épico "Fontes" pronto para começar \(2 cards\): libere os cards um a um \("libera o #21"/);
  assert.match(offer, /rode o \/plan-epic fontes para planejar todos agora/);
  // Começou (um card tem branch) ou tem um card só: o fluxo de sempre, sem a oferta.
  const started = [card(21, 'agente', { epico: 'fontes', branch: 'slice/21-x' }), card(22, 'backlog', { epico: 'fontes' })];
  assert.ok(!fromBoard({ ...board(started), epics }).now.some((item) => item.includes('/plan-epic')));
  assert.ok(!fromBoard({ ...board([card(21, 'backlog', { epico: 'fontes' })]), epics }).now.some((item) => item.includes('/plan-epic')));
});
