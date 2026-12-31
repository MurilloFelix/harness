// Coluna de um card pelas regras de `.harness/board/README.md` (seção Colunas). Função pura:
// quem chama junta o card, a branch, o PR e os arquivos da fatia.
//
// `pr` é `null` quando não há PR e `undefined` quando o estado dos PRs não pôde ser consultado.
// `autonomy` é o modo que vale para o card (`guiado` ou `piloto`, ver pilot.js): no piloto, o
// PR aprovado pelo verificador é mergeado pelo agente, e o teste manual fica para o release.

import { ciSummary } from './github.js';

const OWNER_COLUMNS = ['ideias', 'backlog', 'start', 'feito', 'descartado'];

export function computeColumn({ card, branch, pr, slice, openDependencies = [], releasePr, autonomy = 'guiado' }) {
  if (card.tipo === 'release') return releaseColumn(card, releasePr);
  if (!branch) return columnWithoutBranch(card, openDependencies);
  const result = columnWithBranch(card, pr, slice, openDependencies, autonomy);
  if (slice?.planChanged && result.column !== 'feito') {
    return { ...result, warning: 'o plano mudou depois da aprovação, fora das Emendas: volte o texto ou registre uma emenda' };
  }
  return result;
}

function columnWithoutBranch(card, openDependencies) {
  if (!OWNER_COLUMNS.includes(card.coluna)) {
    return { column: 'ideias', warning: `coluna desconhecida: ${card.coluna ?? '(vazia)'}` };
  }
  if (card.coluna === 'start' && openDependencies.length > 0) {
    return { column: 'bloqueado', detail: `espera ${openDependencies.map((id) => `#${id}`).join(', ')}` };
  }
  if (card.coluna === 'start' && isScreen(card)) return owner('tela', { detail: 'esperando você começar' });
  return { column: card.coluna };
}

// Card de tela (correção com a tag `tela`, ver o comando /tela): o dono ajusta olhando, numa
// sessão com ele. Até o PR, a vez é dele, e nem o /cycle nem o `harness run` pegam o card.
const isScreen = (card) => card.tipo === 'correcao' && (card.tags ?? []).includes('tela');

function columnWithBranch(card, pr, slice, openDependencies, autonomy) {
  const shared = sharedRules(pr, slice);
  if (shared) return shared;
  if (card.tipo === 'correcao') {
    if (pr?.state === 'OPEN') return autonomy === 'piloto' ? agentMerge(pr) : owner('merge', { link: pr.url });
    if (isScreen(card)) return owner('tela', { detail: 'ajustando com você' });
    if (pr === undefined) return agent('corrigindo ou abrindo o PR', { warning: 'estado do PR não conferido (sem gh)' });
    return agent('corrigindo');
  }
  return sliceRules(pr, slice, openDependencies, autonomy, card.tamanho === 'pequeno');
}

// Linhas 1 a 4 da tabela, que valem para fatia e correção.
function sharedRules(pr, slice) {
  if (pr?.state === 'MERGED') return { column: 'feito', detail: 'PR mergeado: falta apagar a branch e o worktree (harness prune)' };
  if (pr?.state === 'CLOSED') return owner('decisao', { detail: 'PR fechado sem merge: descartar ou voltar com o PR', link: pr.url });
  if (slice?.pendencias.owner > 0) return owner('decisao', { file: 'pendencias.md' });
  if (slice?.pendencias.agent > 0) return agent('atendendo pedido do dono', { file: 'pendencias.md' });
  return null;
}

// Verificação aprovada com o PR aberto: no piloto, o agente mergeia; no guiado, o dono testa ou mergeia.
function approvedRules(pr, verification, autonomy) {
  if (autonomy === 'piloto') return agentMerge(pr, verification.file);
  const reason = verification.checklistOpen > 0 ? 'teste' : 'merge';
  const extra = pr === undefined ? { warning: 'estado do PR não conferido (sem gh)' } : { link: pr.url };
  return owner(reason, { file: verification.file, ...extra });
}

// Card pequeno (`tamanho: pequeno`), sem plano: o implementador trabalha a partir do card, e o
// verificador confere o *O que entrega*. Daí em diante, como uma fatia.
function smallRules(pr, slice, autonomy) {
  const verification = slice?.lastVerification;
  if (verification?.result === 'aprovado' && (pr?.state === 'OPEN' || pr === undefined)) return approvedRules(pr, verification, autonomy);
  if (!verification) return agent('implementando (card pequeno, sem plano)');
  if (verification.result === 'aprovado') return agent('abrindo o PR');
  return agent('corrigindo o que a verificação apontou');
}

// Linhas 5 a 11.
function sliceRules(pr, slice, openDependencies = [], autonomy = 'guiado', small = false) {
  if (!slice?.hasPlan && !small) return agent('planejando');
  if (!slice?.hasPlan) return smallRules(pr, slice, autonomy);
  if (slice.pendingAmendments.length > 0) {
    return owner('emenda', { file: 'plan.md', detail: slice.pendingAmendments.join(', ') });
  }
  const verification = slice.lastVerification;
  if (verification?.result === 'aprovado' && (pr?.state === 'OPEN' || pr === undefined)) return approvedRules(pr, verification, autonomy);
  // Plano aprovado antes de a dependência ser mergeada (o /plan-epic planeja o épico inteiro):
  // ele espera a dependência como um card do Start, e só então vai para a trilha.
  if (slice.planStatus === 'aprovado' && openDependencies.length > 0) {
    return { column: 'bloqueado', detail: `plano aprovado; espera ${openDependencies.map((id) => `#${id}`).join(', ')}` };
  }
  const byStatus = {
    aprovado: 'esperando trilha',
    'em-implementacao': 'implementando',
    implementado: verification ? 'verificando ou abrindo o PR' : 'verificando',
  };
  if (byStatus[slice.planStatus]) return agent(byStatus[slice.planStatus]);
  const verdict = slice.lastCritique?.verdict;
  if (verdict === 'aprovado' || verdict === 'aprovado-com-ressalvas') {
    // Piloto: sem decisão irreversível, o próprio agente aprova o plano (harness approve --auto).
    if (autonomy === 'piloto' && !(slice.irreversible?.length > 0)) return agent('aprovar o plano pelo piloto (harness approve --auto)', { file: 'plan.md' });
    return owner('plano', { file: 'plan.md' });
  }
  return agent(slice.lastCritique ? 'revisando o plano' : 'planejando');
}

function releaseColumn(card, releasePr) {
  if (card.coluna === 'feito' || card.coluna === 'descartado') return { column: card.coluna };
  if (releasePr?.state === 'OPEN') {
    // Itens demais para o dono: antes, o tech lead escreve o roteiro das principais experiências.
    if (card.releaseNeedsScript) return agent('escrever o roteiro do teste do release', { link: releasePr.url });
    // Piloto: o teste do release e as decisões do piloto vêm antes do merge na estável.
    if (card.releaseOpen > 0) return owner('teste-release', { link: releasePr.url, detail: `${card.releaseOpen} item(ns) no teste do release` });
    return owner('release', { link: releasePr.url });
  }
  if (releasePr?.state === 'MERGED') return { column: 'feito', detail: 'PR de release mergeado: marcar o card como feito' };
  if (card.coluna === 'start' && releasePr === undefined) {
    return agent('abrir ou acompanhar o PR de release', { warning: 'estado do PR não conferido (sem gh)' });
  }
  if (card.coluna === 'start') return agent('abrir o PR de release');
  return columnWithoutBranch(card, []);
}

// Piloto: o PR aprovado é do agente, que mergeia na integração pelo `harness merge` quando o
// CI deixa. A checklist manual que sobrou vai para o teste do release.
function agentMerge(pr, file) {
  const extra = file ? { file } : {};
  if (pr === undefined) return agent('mergear na integração (harness merge)', { ...extra, warning: 'estado do PR não conferido (sem gh)' });
  const ci = ciSummary(pr.statusCheckRollup);
  if (ci === 'falhou') return agent('o CI do PR falhou: corrigir antes do merge', { ...extra, link: pr.url });
  if (ci === 'rodando') return agent('esperando o CI para mergear', { ...extra, link: pr.url });
  return agent('mergear na integração (harness merge)', { ...extra, link: pr.url });
}

function owner(reason, extra = {}) {
  return { column: 'dono', reason, ...extra };
}

function agent(detail, extra = {}) {
  return { column: 'agente', detail, ...extra };
}
