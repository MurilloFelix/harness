// O modo piloto: quanto o agente anda sem o dono. No `guiado`, o dono aprova, testa e mergeia
// cada card. No `piloto`, o agente mergeia na integração o que o verificador aprovou, e o teste
// manual do dono fica para o release (ver notas/2026-12-18-modo-piloto.md).

export const AUTONOMY_MODES = ['guiado', 'piloto'];

// O modo que vale para o card: o campo `autonomia` dele ou o `autonomy` do harness.yml. Pedir
// o piloto onde ele não pode valer devolve o guiado, com o motivo em `blocked`.
export function autonomyOf(card, params, layout) {
  const wanted = AUTONOMY_MODES.includes(card.autonomia) ? card.autonomia : params.autonomy;
  if (wanted !== 'piloto') return { mode: 'guiado' };
  const blocked = pilotBlocked(params, layout);
  return blocked ? { mode: 'guiado', blocked } : { mode: 'piloto' };
}

// Onde o piloto não vale: no repositório do time, e sem uma integração separada da estável,
// que é do dono.
export function pilotBlocked(params, layout) {
  if (layout.silent || layout.workspace) return 'no modo silencioso e no workspace, os repositórios são do time: o merge continua com o dono';
  if (params.integration === params.stable) {
    return `a integração (${params.integration}) é a própria estável, que é só do dono: crie uma branch de integração (dev) e aponte o integration_branch para ela`;
  }
  return null;
}

// Os avisos do quadro: card com `autonomia` desconhecida e piloto pedido onde não vale.
export function autonomyWarnings(cards, params, layout) {
  const warnings = cards
    .filter((card) => card.autonomia !== null && card.autonomia !== undefined && !AUTONOMY_MODES.includes(card.autonomia))
    .map((card) => `#${card.id}: autonomia "${card.autonomia}" desconhecida (guiado ou piloto); vale a do harness.yml (${params.autonomy})`);
  const wantsPilot = params.autonomy === 'piloto' || cards.some((card) => card.autonomia === 'piloto');
  const blocked = wantsPilot ? pilotBlocked(params, layout) : null;
  if (blocked) warnings.push(`piloto pedido, mas vale o guiado: ${blocked}`);
  return warnings;
}
