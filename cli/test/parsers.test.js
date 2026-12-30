import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PARAMS, fromLegacyTable, fromYaml } from '../src/config.js';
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
    '- **Commit:** `abc1234`',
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
  assert.deepEqual(verificationState(text), { result: 'aprovado', checklistOpen: 1, checklistDone: 1, commit: 'abc1234' });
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

test('harness.yml: lê os valores, diz de onde veio cada um e mantém o padrão no resto', () => {
  const { params, sources, warnings } = fromYaml(
    ['# comentário', 'integration_branch: develop   # onde os PRs entram', 'tracks: 2', 'owner: Murillo'].join('\n'),
  );
  assert.deepEqual(params, { ...DEFAULT_PARAMS, integration: 'develop', tracks: 2, owner: 'Murillo' });
  assert.equal(sources.tracks, 'harness.yml');
  assert.equal(sources.openPlans, 'padrão');
  assert.deepEqual(warnings, []);
});

test('harness.yml: chave desconhecida, valor inválido e dono do modelo viram aviso', () => {
  const { params, warnings } = fromYaml(['trakcs: 3', 'open_plans: 0', 'slice_prefix:', 'owner: <seu nome>'].join('\n'));
  assert.deepEqual(params, DEFAULT_PARAMS);
  assert.equal(warnings.length, 4);
  assert.match(warnings[0], /chave desconhecida "trakcs"/);
  assert.match(warnings[1], /"open_plans" precisa ser um número inteiro a partir de 1; vale o padrão \(2\)/);
});

test('tabela antiga do AGENTS.md: lê o que existe e avisa que é o formato antigo', () => {
  const table = [
    '| Parâmetro | Valor |',
    '|---|---|',
    '| Branch de integração | `develop` |',
    '| Prefixo de fatia | `feat/<id>-<slug>` |',
    '| Pasta dos worktrees | `.wt/` (no `.gitignore`) |',
    '| Trilhas (fatias implementando, até o merge) | 2 |',
    '| Dono (aprova e faz merge) | <nome> |',
  ].join('\n');
  const { params, sources, warnings } = fromLegacyTable(table);
  assert.deepEqual(params, { ...DEFAULT_PARAMS, integration: 'develop', slicePrefix: 'feat/', worktreesDir: '.wt', tracks: 2 });
  assert.equal(sources.integration, 'AGENTS.md');
  assert.match(warnings[0], /formato antigo/);
});

test('harness.yml: o modelo das correções, com o padrão, vazio (o do agente) ou outro', () => {
  assert.equal(DEFAULT_PARAMS.fixModel, 'haiku');
  assert.equal(fromYaml('fix_model:').params.fixModel, null, 'vazio: vale o do arquivo do agente');
  assert.equal(fromYaml('fix_model: sonnet').params.fixModel, 'sonnet');
  const roles = fromYaml('plan_model: sonnet\ncritic_model:\nimplementer_model: sonnet\nverifier_model: haiku').params;
  assert.deepEqual([roles.planModel, roles.criticModel, roles.implementerModel, roles.verifierModel], ['sonnet', null, 'sonnet', 'haiku']);
  assert.equal(DEFAULT_PARAMS.planModel, null, 'sem a chave: o modelo do arquivo do agente');
  const { params, warnings } = fromYaml('fix_model: [haiku]');
  assert.equal(params.fixModel, 'haiku');
  assert.match(warnings[0], /"fix_model" precisa ser um apelido/);
  const full = fromYaml('implementer_model: claude-opus-5-6\nlead_model: claude-opus-5-6');
  assert.equal(full.params.implementerModel, null, 'a chamada de subagente só aceita apelido');
  assert.equal(full.params.leadModel, 'claude-opus-5-6', 'o --model aceita o ID completo');
  assert.match(full.warnings[0], /"implementer_model" precisa ser um apelido.*vale o padrão \(vazio\)/);
});

test('harness.yml: o esforço por papel, vazio por padrão, e só os níveis do Claude Code', () => {
  const names = ['planEffort', 'criticEffort', 'implementerEffort', 'verifierEffort', 'fixEffort', 'leadEffort'];
  assert.deepEqual(names.map((name) => DEFAULT_PARAMS[name]), names.map(() => null));
  const { params, warnings } = fromYaml('implementer_effort: medium\ncritic_effort:\nplan_effort: muito');
  assert.deepEqual([params.implementerEffort, params.criticEffort, params.planEffort], ['medium', null, null]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /"plan_effort" precisa ser low, medium, high, xhigh, max ou vazio/);
});
