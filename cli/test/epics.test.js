import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEpic, requirementIds } from '../src/epics.js';
import { parseFrontMatter } from '../src/frontmatter.js';

const VALID = `---
slug: audio
titulo: Áudio
status: refinado
---

# Áudio

## Objetivo

Tocar sons pelo Stream Deck.

## Contexto

O módulo \`crates/audio\` já toca arquivos locais.

## Escopo

**Dentro:**

- Sons locais.

**Fora:**

- Streaming.

## Requisitos

- **R1:** Uma tecla toca um som.
- **R2:** O volume aparece na tecla.

## Pronto quando

Tocar um som numa tecla, no meio de uma call.

## Riscos

- O driver some. Impacto: médio. Mitigação: reconectar.

## Inferências

- **INF1:** Só arquivos \`.mp3\`. Base: \`crates/audio/src/lib.rs:20\`. Se estiver errado: R1.

## Decisões do dono

- Stream Deck de 15 teclas: sim (2026-11-28).

## Em aberto

- _nada_

## Cards

- #10 Tocar som (cobre R1)
- #11 Volume na tecla (cobre R2)
`;

const epic = (text, status = parseFrontMatter(text).data.status ?? null) => ({
  slug: 'audio',
  text,
  status,
  requirements: requirementIds(text),
});
const card = (id, cobre, extra = {}) => ({ id, epico: 'audio', coluna: 'backlog', cobre, ...extra });

test('o épico refinado completo passa', () => {
  assert.deepEqual(checkEpic(epic(VALID), []), { errors: [], warnings: [] });
});

test('requisitos: lê os ids e recusa a seção vazia ou com id repetido', () => {
  assert.deepEqual(requirementIds(VALID), ['R1', 'R2']);
  const none = VALID.replace(/- \*\*R\d:\*\*.*\n/g, '');
  assert.ok(checkEpic(epic(none), []).errors.includes('"Requisitos" sem nenhum requisito com id (- **R1:** ...)'));
  assert.ok(checkEpic(epic(VALID.replace('**R2:**', '**R1:**')), []).errors.includes('R1: id repetido'));
});

test('seção ausente, marcador do modelo e inferência sem base são erro no refinado', () => {
  const { errors } = checkEpic(
    epic(VALID.replace('## Riscos', '## Outra').replace('Sons locais.', '<o que entra>').replace(' Base: `crates/audio/src/lib.rs:20`.', '')),
    [],
  );
  assert.ok(errors.includes('falta a seção "## Riscos"'));
  assert.ok(errors.some((error) => /marcador do modelo sem preencher \(<o que entra>\)/.test(error)));
  assert.ok(errors.includes('INF1: falta "Base:", de onde veio a suposição'));
});

test('no rascunho, o que falta é aviso, não erro', () => {
  const draft = VALID.replace('status: refinado', 'status: rascunho').replace('## Riscos', '## Outra');
  const result = checkEpic(epic(draft), []);
  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.includes('falta a seção "## Riscos"'));
});

test('épico sem status é do formato antigo: só um aviso', () => {
  const result = checkEpic(epic('---\nslug: audio\n---\n# Áudio\n', null), []);
  assert.deepEqual(result.errors, []);
  assert.match(result.warnings[0], /formato antigo, de antes dos requisitos/);
});

test('status inválido é erro', () => {
  assert.match(checkEpic(epic(VALID, 'pronto'), []).errors[0], /"status" inválido: pronto/);
});

test('quebrado: todo requisito coberto por um card do épico', () => {
  const broken = epic(VALID.replace('status: refinado', 'status: quebrado'));
  assert.deepEqual(checkEpic(broken, [card(10, ['R1']), card(11, ['R2'])]), { errors: [], warnings: [] });

  const missing = checkEpic(broken, [card(10, ['R1']), card(11, [], { coluna: 'descartado', cobre: ['R2'] })]);
  assert.deepEqual(missing.errors, ['R2 não é coberto por nenhum card (campo "cobre")']);

  const unknown = checkEpic(broken, [card(10, ['R1', 'R9']), card(11, ['R2'])]);
  assert.deepEqual(unknown.errors, ['#10 cobre R9, que não existe no épico']);

  const unlisted = checkEpic(broken, [card(10, ['R1']), card(11, ['R2']), card(12, ['R1'])]);
  assert.deepEqual(unlisted.warnings, ['#12 é do épico, mas não está na seção "Cards"']);

  assert.match(checkEpic(broken, []).errors[0], /sem nenhum card/);
});

test('o _epic.md do template, preenchido, passa: as seções do modelo são as que o check pede', () => {
  const template = fs.readFileSync(fileURLToPath(new URL('../../template/core/.harness/board/_epic.md', import.meta.url)), 'utf8');
  const titles = [...template.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  const valid = [...VALID.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  // Mudanças é opcional: só ganha linhas quando o épico muda depois de quebrado (/edit-epic).
  assert.deepEqual(titles, [...valid, 'Mudanças']);
  const result = checkEpic(epic(template, 'refinado'), []);
  assert.ok(result.errors.some((error) => error.includes('marcador do modelo')), 'o modelo cru tem marcadores');
});
