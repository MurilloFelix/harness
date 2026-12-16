import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadBoard } from '../src/board.js';
import { fromYaml } from '../src/config.js';
import { makeTemp } from './temp.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
let repo;

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=teste', '-c', 'user.email=teste@exemplo', ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

function write(root, file, text) {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

function card(root, id, slug, fields) {
  const lines = Object.entries({ id, titulo: `Card ${id}`, tipo: 'fatia', depende: '[]', ...fields }).map(
    ([key, value]) => `${key}: ${value}`,
  );
  write(root, `docs/board/cards/${id}-${slug}.md`, `---\n${lines.join('\n')}\n---\n\n# ${id}\n`);
}

before(() => {
  repo = makeTemp('harness-board-');
  git(repo, 'init', '-q', '-b', 'dev');
  write(repo, 'AGENTS.md', '## Parâmetros do fluxo\n\n| Parâmetro | Valor |\n|---|---|\n| Trilhas | 2 |\n');
  card(repo, 1, 'base', { coluna: 'feito' });
  card(repo, 2, 'livre', { coluna: 'start', depende: '[1]' });
  card(repo, 3, 'preso', { coluna: 'start', depende: '[5]' });
  card(repo, 4, 'em-critica', { coluna: 'start' });
  card(repo, 5, 'guardado', { coluna: 'backlog' });
  card(repo, 6, 'sem-worktree', { coluna: 'start' });
  card(repo, 7, 'urgente', { coluna: 'start', prioridade: 1 });
  card(repo, 8, 'orfao', { coluna: 'ideias', depende: '[99]' });
  // Dependência de um descartado: só avisa se quem depende ainda está aberto.
  card(repo, 9, 'abandonado', { coluna: 'descartado' });
  card(repo, 10, 'descartado-junto', { coluna: 'descartado', depende: '[9]' });
  card(repo, 11, 'feito-antes', { coluna: 'feito', depende: '[9, 99]' });
  card(repo, 12, 'ainda-espera', { coluna: 'backlog', depende: '[9]' });
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'quadro');

  // #6: branch sem worktree, com o plano só commitado na branch.
  git(repo, 'branch', 'slice/6-sem-worktree');
  const scratch = makeTemp('harness-scratch-');
  git(repo, 'worktree', 'add', '-q', scratch, 'slice/6-sem-worktree');
  write(scratch, 'docs/plans/6-sem-worktree/plan.md', '- **Status:** Em implementação (aprovado em 2026-11-20)\n');
  git(scratch, 'add', '.');
  git(scratch, 'commit', '-q', '-m', 'plano');
  git(repo, 'worktree', 'remove', scratch);

  // #4: worktree com a crítica aprovada ainda sem commit.
  const worktree = path.join(repo, '.worktrees', '4-em-critica');
  git(repo, 'worktree', 'add', '-q', '-b', 'slice/4-em-critica', worktree);
  write(worktree, 'docs/plans/4-em-critica/plan.md', '- **Status:** Em crítica (revisão 1)\n');
  write(worktree, 'docs/plans/4-em-critica/critique-r1.md', '- **Veredito:** PRECISA REVISÃO\n');
  write(worktree, 'docs/plans/4-em-critica/critique-r2.md', '- **Veredito:** APROVADO COM RESSALVAS\n');
});

after(() => fs.rmSync(repo, { recursive: true, force: true }));

const byId = (board) => new Map(board.cards.map((entry) => [entry.id, entry]));

test('calcula as colunas a partir da integração, das branches e dos worktrees', () => {
  const cards = byId(loadBoard(repo, { useGitHub: false }));
  assert.equal(cards.get(1).column, 'feito');
  assert.equal(cards.get(2).column, 'start');
  assert.deepEqual([cards.get(3).column, cards.get(3).detail], ['bloqueado', 'espera #5']);
  assert.equal(cards.get(5).column, 'backlog');
  assert.deepEqual([cards.get(6).column, cards.get(6).detail], ['agente', 'implementando']);
});

test('lê o worktree com o que não foi commitado e aponta o arquivo dentro dele', () => {
  const entry = byId(loadBoard(repo, { useGitHub: false })).get(4);
  assert.deepEqual([entry.column, entry.reason], ['dono', 'plano']);
  assert.equal(entry.file, path.join(repo, '.worktrees', '4-em-critica', 'docs/plans/4-em-critica/plan.md'));
});

test('funciona chamado de dentro de um worktree', () => {
  const board = loadBoard(path.join(repo, '.worktrees', '4-em-critica'), { useGitHub: false });
  assert.equal(byId(board).get(2).column, 'start');
});

test('conta trilhas e planos abertos e avisa dependência inexistente ou descartada, só de card aberto', () => {
  const board = loadBoard(repo, { useGitHub: false });
  assert.deepEqual(board.capacity, { tracks: { used: 1, limit: 2 }, openPlans: { used: 1, limit: 2 }, ownerQueue: { used: 0, limit: 3 } });
  assert.ok(board.warnings.some((warning) => warning.includes('#8 depende de #99')));
  assert.ok(board.warnings.includes('#12 depende de #9, que foi descartado: bloqueia para sempre'));
  assert.ok(!board.warnings.some((warning) => /^#1[01] depende/.test(warning)), 'card feito ou descartado não avisa dependência');
});

test('a CLI imprime o quadro e o JSON com a ordem do Start', () => {
  const text = execFileSync('node', [BIN, 'status', '--no-gh', '--repo', repo], { encoding: 'utf8' });
  assert.match(text, /Com você\n {2}- #4 Card 4: plano/);
  assert.match(text, /Bloqueado\n {2}- #3 Card 3: espera #5/);
  const json = JSON.parse(execFileSync('node', [BIN, 'status', '--json', '--no-gh', '--repo', repo], { encoding: 'utf8' }));
  assert.deepEqual(json.startOrder, [7, 2]);
});

const cli = (...args) => execFileSync('node', [BIN, ...args, '--repo', repo], { encoding: 'utf8', stdio: 'pipe' });

test('round diz o próximo arquivo de rodada, no worktree ou na branch', () => {
  const worktree = path.join(repo, '.worktrees', '4-em-critica', 'docs/plans/4-em-critica');
  assert.equal(cli('round', '4', 'critique').trim(), path.join(worktree, 'critique-r3.md'));
  assert.equal(cli('round', '4', 'critique', '--amendment', 'E1').trim(), path.join(worktree, 'critique-e1-r1.md'));
  assert.equal(cli('round', '6', 'verification').trim(), 'slice/6-sem-worktree:docs/plans/6-sem-worktree/verification-r1.md');
});

test('round e check-plan recusam card sem branch', () => {
  assert.throws(() => cli('round', '2', 'critique'), (error) => error.status === 1 && /não tem branch/.test(error.stderr));
  assert.throws(() => cli('check-plan', '99'), (error) => /o card #99 não existe/.test(error.stderr));
});

test('check-plan sai com 1 quando o plano tem erro e mostra os erros', () => {
  assert.throws(
    () => cli('check-plan', '4'),
    (error) => error.status === 1 && /Erros \(corrija antes da crítica\)/.test(error.stdout) && /falta a seção "## Objetivo"/.test(error.stdout),
  );
  const json = (() => {
    try {
      return cli('check-plan', '6', '--json');
    } catch (error) {
      return error.stdout;
    }
  })();
  assert.ok(JSON.parse(json).errors.length > 0);
});

test('o harness.yml ganha da tabela antiga do AGENTS.md', (t) => {
  const file = path.join(repo, 'harness.yml');
  fs.writeFileSync(file, 'tracks: 3\nopen_plans: 1\n');
  t.after(() => fs.rmSync(file));
  const board = loadBoard(repo, { useGitHub: false });
  assert.deepEqual(board.capacity, { tracks: { used: 1, limit: 3 }, openPlans: { used: 1, limit: 1 }, ownerQueue: { used: 0, limit: 3 } });
  assert.ok(!board.warnings.some((warning) => warning.includes('formato antigo')));
  assert.match(cli('config'), /tracks\s+3\s+harness\.yml/);
});

test('o harness.yml do template é lido sem aviso além do dono', () => {
  const template = fileURLToPath(new URL('../../template/project/.harness/harness.yml', import.meta.url));
  const { warnings, sources } = fromYaml(fs.readFileSync(template, 'utf8'));
  assert.deepEqual(warnings, ['harness.yml: "owner" ainda com o texto do modelo']);
  // O repos é só do workspace: o install --workspace escreve, e o modelo não traz. O ticket_label e o
  // ticket_url são só de quem tem board do time: o modelo também não traz, e o update não os acrescenta.
  assert.ok(Object.entries(sources).every(([name, source]) => ['owner', 'repos', 'ticketLabel', 'ticketUrl'].includes(name) || source === 'harness.yml'));
});

test('check-epic: rascunho passa com avisos, quebrado sem card sai com 1, slug desconhecido é erro', (t) => {
  const file = path.join(repo, 'docs/board/epics/som.md');
  write(repo, 'docs/board/epics/som.md', '---\nslug: som\ntitulo: Som\nstatus: rascunho\n---\n\n# Som\n\n## Requisitos\n\n- **R1:** toca.\n');
  t.after(() => fs.rmSync(file));
  assert.match(cli('check-epic', 'som'), /\(rascunho\): 0 erros, \d+ avisos/);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('status: rascunho', 'status: quebrado'));
  assert.throws(() => cli('check-epic', 'som'), (error) => error.status === 1 && /épico quebrado sem nenhum card/.test(error.stdout));
  assert.throws(() => cli('check-epic', 'nada'), (error) => /o épico "nada" não existe/.test(error.stderr));
});

test('a CLI recusa comando desconhecido com código 2', () => {
  assert.throws(() => execFileSync('node', [BIN, 'voar'], { stdio: 'pipe' }), (error) => error.status === 2);
});

test('modelo: o harness.yml do Harness traz o fix_model, que o update acrescenta nos projetos', () => {
  const template = fs.readFileSync(new URL('../../template/project/.harness/harness.yml', import.meta.url), 'utf8');
  assert.match(template, /^fix_model: haiku {2,}# /m);
});

test('dependência com o PR mergeado libera quem espera, antes de o prune gravar o feito', () => {
  const root = makeTemp('harness-board-');
  try {
    git(root, 'init', '-q', '-b', 'dev');
    card(root, 1, 'base', { coluna: 'start' });
    card(root, 2, 'depois', { coluna: 'start', depende: '[1]' });
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'quadro');
    git(root, 'branch', 'slice/1-base');
    const pr = (state) => () => [{ number: 7, state, headRefName: 'slice/1-base', baseRefName: 'dev', title: '[1] base', url: 'u' }];
    const columns = (state) => new Map(loadBoard(root, { pullRequestsFor: pr(state) }).cards.map((entry) => [entry.id, [entry.column, entry.detail ?? null]]));

    const merged = columns('MERGED');
    assert.equal(merged.get(1)[0], 'feito', 'o PR mergeado põe o #1 em Feito');
    assert.deepEqual(merged.get(2), ['start', null], 'e o #2 deixa de esperar');

    const open = columns('OPEN');
    assert.notEqual(open.get(1)[0], 'feito');
    assert.deepEqual(open.get(2), ['bloqueado', 'espera #1'], 'com o PR aberto, ainda espera');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('card com branch sem worktree: a leitura da branch fica guardada pelo commit, e um commit novo é lido de novo', (t) => {
  const root = makeTemp('harness-board-cache-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  git(root, 'init', '-q', '-b', 'dev');
  write(root, 'AGENTS.md', '## Parâmetros do fluxo\n\n| Parâmetro | Valor |\n|---|---|\n| Trilhas | 2 |\n');
  card(root, 1, 'longe', { coluna: 'start' });
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'quadro');
  const commitPlan = (status) => {
    const scratch = makeTemp('harness-board-cache-wt-');
    git(root, 'worktree', 'add', '-q', ...(status.includes('crítica') ? ['-b', 'slice/1-longe'] : []), scratch, ...(status.includes('crítica') ? [] : ['slice/1-longe']));
    write(scratch, 'docs/plans/1-longe/plan.md', `- **Status:** ${status}\n`);
    git(scratch, 'add', '.');
    git(scratch, 'commit', '-q', '-m', status);
    git(root, 'worktree', 'remove', scratch);
  };
  commitPlan('Em crítica (revisão 1)');

  const childProcess = createRequire(import.meta.url)('node:child_process');
  const original = childProcess.execFileSync;
  const reads = [];
  childProcess.execFileSync = function (command, args, ...rest) {
    if (command === 'git' && ['ls-tree', 'show'].some((name) => args.includes(name))) reads.push(args.join(' '));
    return original.call(this, command, args, ...rest);
  };
  syncBuiltinESMExports();
  t.after(() => {
    childProcess.execFileSync = original;
    syncBuiltinESMExports();
  });

  assert.equal(loadBoard(root, { useGitHub: false }).cards[0].planStatus, 'em-critica');
  assert.ok(reads.length > 0, 'a primeira carga lê a branch');
  reads.length = 0;
  assert.equal(loadBoard(root, { useGitHub: false }).cards[0].planStatus, 'em-critica');
  assert.deepEqual(reads, [], 'a segunda carga não roda o git para a branch');

  commitPlan('Em implementação (aprovado em 2026-12-09)');
  assert.equal(loadBoard(root, { useGitHub: false }).cards[0].planStatus, 'em-implementacao', 'o commit novo é lido');
});

test('sem gh, o card de um repositório só com a verificação aprovada vai para o dono com aviso, não volta para o agente', () => {
  const root = makeTemp('harness-sem-gh-');
  try {
    git(root, 'init', '-q', '-b', 'dev');
    card(root, 1, 'pronto', { coluna: 'start' });
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'quadro');
    const worktree = path.join(root, '.worktrees', '1-pronto');
    git(root, 'worktree', 'add', '-q', '-b', 'slice/1-pronto', worktree);
    write(worktree, 'docs/plans/1-pronto/plan.md', '- **Status:** Implementado (aprovado em 2026-12-01)\n');
    write(worktree, 'docs/plans/1-pronto/verification-r1.md', '- **Resultado:** APROVADO\n\n## Checklist manual\n\n- [ ] **M1:** Abrir.\n');
    const entry = loadBoard(root, { useGitHub: false }).cards[0];
    assert.deepEqual([entry.column, entry.reason], ['dono', 'teste']);
    assert.match(entry.warning ?? '', /não conferido \(sem gh\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('o card que espera o teste ou o merge do dono sai da trilha e entra na fila do dono', () => {
  const root = makeTemp('harness-fila-dono-');
  try {
    git(root, 'init', '-q', '-b', 'dev');
    card(root, 1, 'testando', { coluna: 'start' });
    card(root, 2, 'implementando', { coluna: 'start' });
    write(root, 'harness.yml', 'tracks: 1\nowner_queue: 2\n');
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'quadro');
    const slice = (id, slug, files) => {
      const worktree = path.join(root, '.worktrees', `${id}-${slug}`);
      git(root, 'worktree', 'add', '-q', '-b', `slice/${id}-${slug}`, worktree);
      for (const [name, text] of Object.entries(files)) write(worktree, `docs/plans/${id}-${slug}/${name}`, text);
    };
    slice(1, 'testando', {
      'plan.md': '- **Status:** Implementado (aprovado em 2026-12-01)\n',
      'verification-r1.md': '- **Resultado:** APROVADO\n\n## Checklist manual\n\n- [ ] **M1:** Abrir.\n',
    });
    slice(2, 'implementando', { 'plan.md': '- **Status:** Em implementação (aprovado em 2026-12-01)\n' });
    const board = loadBoard(root, { useGitHub: false });
    assert.deepEqual(board.capacity.tracks, { used: 1, limit: 1 });
    assert.deepEqual(board.capacity.ownerQueue, { used: 1, limit: 2 });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ticket do board do time: o card e o épico levam o id, o nome e o link do harness.yml', () => {
  const root = makeTemp('harness-ticket-');
  try {
    git(root, 'init', '-q', '-b', 'dev');
    card(root, 1, 'com-ticket', { coluna: 'backlog', ticket: 858840, epico: 'pnpm' });
    card(root, 2, 'sem-ticket', { coluna: 'backlog' });
    write(root, 'docs/board/epics/pnpm.md', '---\nslug: pnpm\ntitulo: pnpm\nstatus: quebrado\nticket: APP-7\n---\n\n# pnpm\n');
    write(root, 'harness.yml', 'ticket_label: Kanbanize\nticket_url: https://exemplo.kanbanize.com/ctrl_board/1/cards/{ticket}/details/\n');
    const board = loadBoard(root, { useGitHub: false });
    const [withTicket, without] = board.cards;
    assert.deepEqual([withTicket.ticket, withTicket.ticketLabel, withTicket.ticketUrl], ['858840', 'Kanbanize', 'https://exemplo.kanbanize.com/ctrl_board/1/cards/858840/details/']);
    assert.deepEqual([without.ticket, without.ticketLabel, without.ticketUrl], [null, undefined, undefined]);
    assert.deepEqual([board.epics[0].ticket, board.epics[0].ticketUrl], ['APP-7', 'https://exemplo.kanbanize.com/ctrl_board/1/cards/APP-7/details/']);
    // Sem as chaves, o id aparece com o nome genérico e sem link.
    fs.rmSync(path.join(root, 'harness.yml'));
    const plain = loadBoard(root, { useGitHub: false }).cards[0];
    assert.deepEqual([plain.ticketLabel, plain.ticketUrl], ['Ticket', null]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('ticket_url sem {ticket} ou fora de http(s) vira aviso e fica sem link', () => {
  const { params, warnings } = fromYaml('ticket_url: https://exemplo.kanbanize.com/cards/\n');
  assert.equal(params.ticketUrl, null);
  assert.match(warnings[0], /"ticket_url" precisa ser um endereço http\(s\) com \{ticket\}/);
  assert.equal(fromYaml('ticket_url: javascript:alert({ticket})\n').params.ticketUrl, null);
});

test('plano aprovado espera a dependência no Bloqueado e vai para a trilha quando ela é feita', () => {
  const root = makeTemp('harness-plano-epico-');
  try {
    git(root, 'init', '-q', '-b', 'dev');
    card(root, 1, 'base', { coluna: 'start' });
    card(root, 2, 'depois', { coluna: 'start', depende: '[1]' });
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'quadro');
    const worktree = path.join(root, '.worktrees', '2-depois');
    git(root, 'worktree', 'add', '-q', '-b', 'slice/2-depois', worktree);
    write(worktree, 'docs/plans/2-depois/plan.md', '- **Status:** Aprovado (2026-12-15)\n');
    const waiting = loadBoard(root, { useGitHub: false }).cards.find((entry) => entry.id === 2);
    assert.deepEqual([waiting.column, waiting.detail], ['bloqueado', 'plano aprovado; espera #1']);
    card(root, 1, 'base', { coluna: 'feito' });
    const free = loadBoard(root, { useGitHub: false }).cards.find((entry) => entry.id === 2);
    assert.deepEqual([free.column, free.detail], ['agente', 'esperando trilha']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
