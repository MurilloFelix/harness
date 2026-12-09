import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { checkPlan } from '../src/plan-check.js';
import { nextRound } from '../src/rounds.js';

const VALID = `# 31: Força o colar

- **Status:** Em crítica (revisão 1)
- **Data:** 2026-11-28
- **Card:** [#31 Força o colar](../../board/cards/31-force-paste.md)
- **Trilha:** independente de: qualquer um. Conflita com: nenhum. Arquivos comuns: nenhum.

## Objetivo

O colar funciona em janelas que bloqueiam.

## Fora de escopo

- Colar imagens.

## Desenho

- \`src/input.rs\`, \`fn paste\`: passa a mandar as teclas.
- \`src/new.rs\`: arquivo novo com o atalho.

### Onde ler

- \`src/input.rs\`: \`fn paste\`: o que muda.
- \`src/big.rs\`:
  - \`fn send_keys\`: o molde.
- \`src/new.rs\`: nasce nesta fatia.

## Passos

1. Testes do atalho.
2. O atalho.

## Critérios de aceite

### A: Automáticos (o verificador executa)

- **A1:** O atalho manda as teclas.
  Comando: \`cargo test paste\`
  Esperado: passa.

### I: Inspeção (o verificador lê o código)

- **I1:** Sem \`unsafe\` fora do módulo.
  Onde: \`src/input.rs\`

### M: Manuais (o dono executa no ambiente manual, vira checklist)

Exemplo, que não conta:

\`\`\`\`markdown
- **M9:** dentro do bloco de código.
\`\`\`\`

- **M1:** Colar no Bloco de Notas.
  1. Abra o Bloco de Notas e aperte \`Ctrl+Shift+V\`.

  Esperado: o texto aparece.

## Riscos

- Janela elevada não recebe as teclas.

## Decisões para o dono (na aprovação)

- _nenhuma_

## Inferências (na aprovação)

- **INF1:** O atalho é \`Ctrl+Shift+V\`. Base: \`src/config.rs:12\` usa esse padrão. Se estiver errado: M1.

## Emendas

- _nenhuma_
`;

const files = { 'src/input.rs': { lines: 120 }, 'src/big.rs': { lines: 900 }, 'src/config.rs': { lines: 40 } };
const fileInfo = (file) => files[file] ?? null;
const check = (plan) => checkPlan(plan, { fileInfo });
const replace = (from, to) => check(VALID.replace(from, to));

test('o plano completo passa sem erro nem aviso', () => {
  assert.deepEqual(check(VALID), { errors: [], warnings: [] });
});

test('critério dentro de bloco de código não conta', () => {
  assert.ok(!check(VALID.replace('- **M1:**', '- **M2:**')).errors.some((error) => error.includes('M9')));
});

test('cabeçalho: status, data, card e trilha do modelo são erro', () => {
  const { errors } = check(
    VALID.replace('Em crítica (revisão 1)', 'Rascunho | Em crítica | Aprovado (AAAA-MM-DD)')
      .replace('2026-11-28', 'AAAA-MM-DD')
      .replace('[#31 Força o colar](../../board/cards/31-force-paste.md)', '[#<id> <título>](x)')
      .replace('independente de: qualquer um.', 'independente de: <cards que podem implementar junto>.'),
  );
  assert.equal(errors.length, 4);
});

test('seção obrigatória ausente é erro', () => {
  assert.deepEqual(replace('## Inferências (na aprovação)', '## Outra coisa').errors, ['falta a seção "## Inferências"']);
});

test('critério A sem comando ou sem esperado é erro; sem crases é aviso', () => {
  assert.deepEqual(replace('  Comando: `cargo test paste`\n', '').errors, ['A1: falta "Comando:"']);
  assert.deepEqual(replace('  Esperado: passa.\n', '').errors, ['A1: falta "Esperado:"']);
  const loose = replace('Comando: `cargo test paste`', 'Comando: a Verificação inteira');
  assert.deepEqual(loose.errors, []);
  assert.equal(loose.warnings.length, 1);
});

test('critério I sem onde, M sem esperado, id repetido e id na subseção errada', () => {
  assert.deepEqual(replace('  Onde: `src/input.rs`\n', '').errors, ['I1: falta "Onde:"']);
  assert.match(replace('  Esperado: o texto aparece.\n', '').errors[0], /^M1: falta "Esperado:"/);
  assert.ok(replace('- **I1:**', '- **A1:**').errors.includes('A1: id repetido'));
  assert.ok(replace('- **I1:**', '- **A2:**').errors.includes('A2: está na subseção I, mas o id é de A'));
});

test('sem nenhum critério é erro', () => {
  const plan = VALID.replace(/- \*\*([AIM])1:\*\*/g, '- **x:**');
  assert.ok(check(plan).errors.includes('"Critérios de aceite" sem nenhum critério com id (A1, I1, E1, M1)'));
});

test('inferência sem base ou sem "se estiver errado" é erro', () => {
  assert.deepEqual(replace(' Base: `src/config.rs:12` usa esse padrão.', '').errors, ['INF1: falta "Base:", de onde veio a suposição']);
  assert.deepEqual(replace(' Se estiver errado: M1.', '').errors, ['INF1: falta "Se estiver errado:"']);
});

test('marcador do modelo sem preencher é erro com a linha', () => {
  const { errors } = replace('2. O atalho.', '2. <passo>');
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^linha \d+: marcador do modelo sem preencher \(<passo>\)$/);
});

test('onde ler: ausente ou vazio é erro', () => {
  assert.ok(replace('### Onde ler', '### Outra').errors.includes('falta a subseção "### Onde ler" no Desenho'));
  const empty = VALID.replace(/### Onde ler[\s\S]*?## Passos/, '### Onde ler\n\nnada\n\n## Passos');
  assert.ok(check(empty).errors.some((error) => error.startsWith('"Onde ler" sem nenhum ponto')));
});

test('onde ler: arquivo grande sem símbolo e arquivo inexistente fora do desenho são aviso', () => {
  const big = replace('- `src/big.rs`:\n  - `fn send_keys`: o molde.', '- `src/big.rs`: o molde.');
  assert.deepEqual(big.warnings, ['Onde ler: `src/big.rs` tem 900 linhas e não diz a função, o tipo ou o padrão de busca']);
  const ghost = replace('- `src/new.rs`: nasce nesta fatia.', '- `src/ghost.rs`: some.');
  assert.deepEqual(ghost.warnings, ['Onde ler: `src/ghost.rs` não existe e não aparece no Desenho como arquivo novo']);
});

test('próxima rodada: crítica, verificação e crítica de emenda', () => {
  const files = ['critique-r1.md', 'critique-r3.md', 'critique-e1-r1.md', 'verification-r1.md', 'plan.md'];
  assert.equal(nextRound(files, 'critique'), 'critique-r4.md');
  assert.equal(nextRound(files, 'verification'), 'verification-r2.md');
  assert.equal(nextRound(files, 'critique', 'E1'), 'critique-e1-r2.md');
  assert.equal(nextRound(files, 'critique', 'e2'), 'critique-e2-r1.md');
  assert.equal(nextRound([], 'verification'), 'verification-r1.md');
});

test('próxima rodada: tipo ou emenda inválidos', () => {
  assert.throws(() => nextRound([], 'review'), /tipo de rodada desconhecido/);
  assert.throws(() => nextRound([], 'critique', 'X1'), /emenda inválida/);
  assert.throws(() => nextRound([], 'verification', 'E1'), /verificação não tem rodada por emenda/);
});

const WITH_E = VALID.replace(
  '### M: Manuais',
  `### E: Evidência (o verificador executa no Ambiente da IA e grava a prova; o dono confere)

- **E1:** O app abre na tela inicial.
  Passos: \`mac build\` e \`mac sim shot inicio\`.
  Esperado: a tela inicial com o banner.
  Evidência: print

### M: Manuais`,
);

test('critério E: passa completo; sem passos, esperado ou evidência é erro; fora da subseção E também', () => {
  assert.deepEqual(check(WITH_E), { errors: [], warnings: [] });
  assert.deepEqual(check(WITH_E.replace('  Passos: `mac build` e `mac sim shot inicio`.\n', '')).errors, ['E1: falta "Passos:", o que o verificador faz no Ambiente da IA']);
  assert.deepEqual(check(WITH_E.replace('  Esperado: a tela inicial com o banner.\n', '')).errors, ['E1: falta "Esperado:", o que a evidência tem de mostrar']);
  assert.deepEqual(check(WITH_E.replace('  Evidência: print\n', '')).errors, ['E1: falta "Evidência:" (print, log ou gif)']);
  assert.ok(check(WITH_E.replace('- **M1:**', '- **E2:**')).errors.includes('E2: está na subseção M, mas o id é de E'));
});

test('o modelo do plano tem a subseção E entre a I e a M', () => {
  const template = fs.readFileSync(new URL('../../template/core/.harness/plans/_template.md', import.meta.url), 'utf8');
  const order = ['### A:', '### I:', '### E:', '### M:'].map((heading) => template.indexOf(heading));
  assert.ok(order.every((index) => index > 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});
