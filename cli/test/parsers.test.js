import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFlowParams, DEFAULT_PARAMS } from '../src/flow-params.js';
import { parseFrontMatter } from '../src/frontmatter.js';
import { critiqueVerdict, pendencias, pendingAmendments, planStatus, verificationState } from '../src/slice.js';

test('front matter: valores, listas, números e comentários', () => {
  const { data, body } = parseFrontMatter(
    [
      '---',
      'id: 31',
      'titulo: Card #3 com cerquilha',
      'coluna: start  # ideias | backlog | start',
      'depende: [12, 15]',
      'tags: []',
      'prioridade:     # opcional',
      'epico: "audio"',
      '---',
      '# corpo',
    ].join('\n'),
  );
  assert.deepEqual(data, {
    id: 31,
    titulo: 'Card #3 com cerquilha',
    coluna: 'start',
    depende: [12, 15],
    tags: [],
    prioridade: null,
    epico: 'audio',
  });
  assert.equal(body, '# corpo');
});

test('front matter: arquivo sem front matter devolve vazio', () => {
  assert.deepEqual(parseFrontMatter('# só corpo').data, {});
});

test('front matter: aceita fim de linha do Windows', () => {
  assert.deepEqual(parseFrontMatter('---\r\nid: 2\r\n---\r\ncorpo').data, { id: 2 });
});

test('status do plano: cada valor do modelo', () => {
  const status = (value) => planStatus(`- **Status:** ${value}`);
  assert.equal(status('Rascunho'), 'rascunho');
  assert.equal(status('Em crítica (revisão 2; [crítica 1](critique-r1.md): PRECISA REVISÃO)'), 'em-critica');
  assert.equal(status('Aprovado (2026-11-20)'), 'aprovado');
  assert.equal(status('Em implementação (aprovado em 2026-11-20)'), 'em-implementacao');
  assert.equal(status('Implementado (aprovado em 2026-11-20)'), 'implementado');
});

test('status do plano: o texto do modelo, sem escolha, não vale', () => {
  assert.equal(planStatus('- **Status:** Rascunho | Em crítica | Aprovado (AAAA-MM-DD)'), null);
  assert.equal(planStatus('# plano sem status'), null);
});

test('emendas: só as sem "aprovado por" ficam pendentes', () => {
  const plan = [
    '## Emendas',
    '',
    '- **E1** (2026-11-20): muda o A3.',
    '  aprovado por Murillo (2026-11-21)',
    '- **E2** (2026-11-22): muda o ícone.',
    '  Crítica: critique-e2-r1.md',
    '',
    '## Outra',
    '- **E9** fora da seção',
  ].join('\n');
  assert.deepEqual(pendingAmendments(plan), ['E2']);
  assert.deepEqual(pendingAmendments('## Emendas\n\n- _nenhuma_'), []);
});

test('veredito da crítica', () => {
  assert.equal(critiqueVerdict('- **Veredito:** APROVADO'), 'aprovado');
  assert.equal(critiqueVerdict('- **Veredito:** APROVADO COM RESSALVAS'), 'aprovado-com-ressalvas');
  assert.equal(critiqueVerdict('- **Veredito:** PRECISA REVISÃO'), 'precisa-revisao');
  assert.equal(critiqueVerdict('- **Veredito:** APROVADO | APROVADO COM RESSALVAS | PRECISA REVISÃO'), null);
});

test('verificação: resultado e checklist manual', () => {
  const text = [
    '- **Resultado:** APROVADO',
    '',
    '## Critérios',
    '- [ ] isto não é da checklist',
    '',
    '## Checklist manual (dono do projeto, Windows 11)',
    '',
    '- [x] **M1:** primeiro',
    '  1. passo',
    '- [ ] **M2:** segundo',
    '',
    '## git status',
  ].join('\n');
  assert.deepEqual(verificationState(text), { result: 'aprovado', checklistOpen: 1, checklistDone: 1 });
});

test('pendências: conta só os itens de primeiro nível abertos', () => {
  const text = [
    '## Para o dono',
    '- [x] respondida',
    '  Resposta: A',
    '- [ ] em aberto',
    '  - [ ] subitem não conta',
    '## Para o agente',
    '- [x] resolvido',
  ].join('\n');
  assert.deepEqual(pendencias(text), { owner: 1, agent: 0 });
  assert.deepEqual(pendencias(null), { owner: 0, agent: 0 });
});

test('parâmetros do fluxo: lê a tabela e mantém o padrão no que falta', () => {
  const agents = [
    '## Parâmetros do fluxo',
    '',
    '| Parâmetro | Valor |',
    '|---|---|',
    '| Branch de integração | `develop` |',
    '| Prefixo de fatia | `feat/<id>-<slug>` |',
    '| Trilhas (fatias implementando, até o merge) | 2 |',
  ].join('\n');
  assert.deepEqual(readFlowParams(agents), { ...DEFAULT_PARAMS, integration: 'develop', slicePrefix: 'feat/', tracks: 2 });
  assert.deepEqual(readFlowParams(null), DEFAULT_PARAMS);
});
