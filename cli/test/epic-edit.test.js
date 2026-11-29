import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEpicEdit } from '../src/epic-edit.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

const card = (id, coluna, cobre, extra = '') => `---\nid: ${id}\ntitulo: Card ${id}\nepico: audio\ncoluna: ${coluna}\ncobre: [${cobre.join(', ')}]\n---\n# ${id}\n${extra}`;
const epic = (requirements, cards, changes = []) =>
  [
    '---',
    'slug: audio',
    'titulo: Áudio',
    'status: quebrado',
    '---',
    '',
    '## Requisitos',
    '',
    ...requirements.map(([id, text]) => `- **${id}:** ${text}`),
    '',
    '## Cards',
    '',
    ...cards.map((line) => `- ${line}`),
    '',
    '## Mudanças',
    '',
    ...(changes.length ? changes : ['- _nenhuma ainda_']),
    '',
  ].join('\n');

const BEFORE = epic(
  [
    ['R1', 'toca um som'],
    ['R2', 'mostra o volume'],
    ['R3', 'muta tudo'],
  ],
  ['#1 Tocar (feito)', '#2 Volume', '#3 Mutar', '#4 Atalho'],
);
const CARDS = [
  { id: 1, before: card(1, 'feito', ['R1']), branch: false },
  { id: 2, before: card(2, 'start', ['R2']), branch: true },
  { id: 3, before: card(3, 'backlog', ['R3']), branch: false },
  { id: 4, before: card(4, 'start', []), branch: false },
];
const unchanged = (overrides = {}) => CARDS.map((entry) => ({ ...entry, after: entry.before, ...(overrides[entry.id] ?? {}) }));

test('mudar épico: descartar e criar cards que não começaram, com a linha em Mudanças, passa', () => {
  const after = epic(
    [
      ['R1', 'toca um som'],
      ['R2', 'mostra o volume'],
      ['R3', 'muta tudo'],
      ['R4', 'muta por grupo'],
    ],
    ['#1 Tocar (feito)', '#2 Volume', '#3 Mutar (descartado)', '#5 Mutar por grupo'],
    ['- 2026-11-29: R4 novo; #3 descartado, o #5 entra no lugar.'],
  );
  const cards = unchanged({ 3: { after: card(3, 'descartado', ['R3']) } });
  cards.push({ id: 5, before: null, after: card(5, 'backlog', ['R3', 'R4']), branch: false });
  assert.deepEqual(checkEpicEdit({ slug: 'audio', before: BEFORE, after, cards }), { errors: [], warnings: [] });
});

test('mudar épico: o que começou não muda, o entregue fica e a numeração não volta', () => {
  const after = epic(
    [
      ['R1', 'toca qualquer som'],
      ['R3', 'muta tudo'],
      ['R2b', 'x'],
    ],
    ['#2 Volume'],
  ).replace('- **R2b:** x', '- **R2:** outra coisa');
  const result = checkEpicEdit({
    slug: 'audio',
    before: BEFORE.replace('- **R2:** mostra o volume\n', ''),
    after: after.replace('- **R2:** outra coisa', '- **R2:** outra coisa'),
    cards: unchanged({ 1: { after: card(1, 'feito', ['R1'], 'mexido') }, 2: { after: card(2, 'start', ['R2'], 'mexido') }, 3: { after: null } }),
  });
  assert.deepEqual(result.errors, [
    '#1 está feito: o arquivo dele não muda',
    '#2 está em andamento (tem branch): o arquivo dele não muda',
    '#3 foi apagado: card não se apaga; para tirar do épico, use coluna: descartado',
    'R2 é novo, mas a numeração já passou dele: requisito novo continua de R4',
    '#1 (feito) não é citado no épico: o que foi entregue continua na história dele (em Cards, com "(feito)")',
  ]);
  assert.ok(result.warnings.some((warning) => /R1 mudou de texto e é coberto pelo #1 \(feito\)/.test(warning)));
  assert.ok(result.warnings.some((warning) => /sem uma linha nova em "## Mudanças"/.test(warning)));
});

test('mudar épico: requisito coberto por card que começou não sai; card em Start avisa', () => {
  const after = epic([['R1', 'toca um som'], ['R3', 'muta tudo']], ['#1 Tocar (feito)'], ['- 2026-11-29: tirei o R2.']);
  const result = checkEpicEdit({ slug: 'audio', before: BEFORE, after, cards: unchanged({ 4: { after: card(4, 'start', [], 'texto novo') } }) });
  assert.deepEqual(result.errors, ['R2 é coberto pelo #2 (em andamento (tem branch)): o requisito não sai do épico']);
  assert.deepEqual(result.warnings, ['#4 estava em Start (liberado pelo dono): confirme a mudança com ele']);
});

test('mudar épico: concluído não muda; apagado e novo têm a regra deles', () => {
  const done = CARDS.map((entry) => ({ ...entry, before: card(entry.id, 'feito', []), branch: false }));
  const result = checkEpicEdit({ slug: 'audio', before: BEFORE, after: BEFORE.replace('toca um som', 'toca'), cards: done.map((entry) => ({ ...entry, after: entry.before })) });
  assert.match(result.errors[0], /está concluído \(todos os cards feitos\): ele não muda/);
  assert.deepEqual(checkEpicEdit({ slug: 'audio', before: BEFORE, after: null, cards: [] }).errors, ['o épico foi apagado: épico não se apaga (o que não vale mais vira uma linha em Mudanças)']);
  assert.deepEqual(checkEpicEdit({ slug: 'audio', before: null, after: BEFORE, cards: [] }).errors, []);
});

const OLD = BEFORE.replace('status: quebrado\n', '');
let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const harness = (...args) => execFileSync('node', [BIN, 'check-epic', 'audio', '--edit', ...args, '--repo', repo], { encoding: 'utf8', stdio: 'pipe' });

before(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-edit-epic-'));
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  // Épico no formato antigo (sem status): o caso do Deckify, e sem o check de forma do quebrado.
  write('docs/board/epics/audio.md', OLD);
  write('docs/board/cards/1-tocar.md', CARDS[0].before);
  write('docs/board/cards/2-volume.md', CARDS[1].before);
  write('docs/board/cards/3-mutar.md', CARDS[2].before);
  write('docs/board/cards/4-atalho.md', CARDS[3].before);
  git('add', '.');
  git('commit', '-q', '-m', 'quadro');
  git('branch', 'slice/2-volume');
});
after(() => fs.rmSync(repo, { recursive: true, force: true }));

test('harness check-epic --edit: compara com o último commit e recusa o card em andamento mexido', () => {
  write('docs/board/cards/3-mutar.md', CARDS[2].before.replace('coluna: backlog', 'coluna: descartado'));
  write('docs/board/epics/audio.md', OLD.replace('#3 Mutar', '#3 Mutar (descartado)').replace('- _nenhuma ainda_', '- 2026-11-29: #3 descartado.'));
  assert.doesNotThrow(() => harness());
  write('docs/board/cards/2-volume.md', CARDS[1].before.replace('titulo: Card 2', 'titulo: Volume novo'));
  assert.throws(
    () => harness(),
    (error) => error.status === 1 && /#2 está em andamento \(tem branch\): o arquivo dele não muda/.test(error.stdout),
  );
});
