import { irreversibleDecisions, planChangedSinceApproval } from './edits.js';
import { field, normalize, section, topLevelBoxes } from './markdown.js';

const PLAN_STATUSES = [
  ['rascunho', 'rascunho'],
  ['em critica', 'em-critica'],
  ['em implementacao', 'em-implementacao'],
  ['implementado', 'implementado'],
  ['aprovado', 'aprovado'],
];

// Lê o estado de uma fatia a partir dos arquivos da pasta `.harness/plans/<id>-<slug>/`.
// `source` esconde de onde eles vêm: o worktree (com o que não foi commitado) ou a branch.
export function readSlice(source) {
  const files = source.list();
  const plan = source.read('plan.md');
  return {
    hasPlan: plan !== null,
    planChanged: plan !== null && planChangedSinceApproval(plan),
    planStatus: plan === null ? null : planStatus(plan),
    pendingAmendments: plan === null ? [] : pendingAmendments(plan),
    irreversible: plan === null ? [] : irreversibleDecisions(plan),
    lastCritique: lastRound(files, /^critique-r(\d+)\.md$/, (text) => ({ verdict: critiqueVerdict(text) }), source),
    lastVerification: lastRound(files, /^verification-r(\d+)\.md$/, verificationState, source),
    pendencias: pendencias(source.read('pendencias.md')),
  };
}

export function planStatus(plan) {
  const value = field(plan, 'Status');
  if (!value || value.includes('|')) return null;
  const text = normalize(value);
  return PLAN_STATUSES.find(([prefix]) => text.startsWith(prefix))?.[1] ?? null;
}

export function pendingAmendments(plan) {
  const text = section(plan, 'Emendas');
  if (!text) return [];
  const pending = [];
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const start = /^- \*\*(E\d+)/.exec(line);
    if (start) {
      current = { id: start[1], approved: false };
      pending.push(current);
    } else if (/^- /.test(line)) {
      current = null;
    }
    if (current && /aprovado por/i.test(line)) current.approved = true;
  }
  return pending.filter((amendment) => !amendment.approved).map((amendment) => amendment.id);
}

export function critiqueVerdict(text) {
  const value = field(text, 'Veredito');
  if (!value || value.includes('|')) return null;
  const verdict = normalize(value);
  if (verdict.startsWith('aprovado com ressalvas')) return 'aprovado-com-ressalvas';
  if (verdict.startsWith('aprovado')) return 'aprovado';
  if (verdict.startsWith('precisa revisao')) return 'precisa-revisao';
  return null;
}

export function verificationState(text) {
  const value = field(text, 'Resultado');
  const result = !value || value.includes('|') ? null : normalize(value).split(/\s/)[0];
  const checklist = topLevelBoxes(section(text, 'Checklist manual'));
  return {
    result: ['aprovado', 'reprovado', 'incompleto'].includes(result) ? result : null,
    checklistOpen: checklist.open,
    checklistDone: checklist.done,
    // O commit verificado (`- **Commit:** abc1234`): o merge do piloto confere que só a
    // `.harness/` mudou depois dele.
    commit: /^[0-9a-f]{7,40}$/i.exec((field(text, 'Commit') ?? '').replace(/`/g, '').trim().split(/\s/)[0])?.[0] ?? null,
  };
}

export function pendencias(text) {
  if (text === null) return { owner: 0, agent: 0 };
  return {
    owner: topLevelBoxes(section(text, 'Para o dono')).open,
    agent: topLevelBoxes(section(text, 'Para o agente')).open,
  };
}

function lastRound(files, pattern, parse, source) {
  const rounds = files
    .map((name) => ({ name, match: pattern.exec(name) }))
    .filter(({ match }) => match)
    .map(({ name, match }) => ({ name, n: Number(match[1]) }))
    .sort((a, b) => b.n - a.n);
  if (rounds.length === 0) return null;
  const [last] = rounds;
  return { n: last.n, file: last.name, ...parse(source.read(last.name) ?? '') };
}
