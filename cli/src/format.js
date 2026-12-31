export const REASONS = {
  plano: 'plano',
  decisao: 'decisão',
  emenda: 'emenda',
  teste: 'teste',
  merge: 'merge',
  release: 'release',
  'teste-release': 'teste do release',
  tela: 'tela',
};

// O quadro no formato do /board: primeiro o que está com o dono, depois o resto.
export function formatBoard(board) {
  const by = (column) => board.cards.filter((card) => card.column === column);
  const lines = [];

  section(lines, 'Com você', by('dono'), (card) => {
    const where = card.file ?? card.link;
    const detail = card.detail ? ` (${card.detail})` : '';
    return `${title(card)}: ${REASONS[card.reason] ?? card.reason}${detail}${where ? `\n      ${where}` : ''}`;
  });
  section(lines, 'Com o agente', by('agente'), (card) => `${title(card)}: ${card.detail}`);
  section(lines, 'Bloqueado', by('bloqueado'), (card) => `${title(card)}: ${card.detail}`);
  section(lines, 'Start (na ordem em que sai)', startOrder(by('start')), title);

  const { tracks, openPlans, ownerQueue } = board.capacity;
  lines.push(`Trilhas: ${tracks.used}/${tracks.limit} · Planos abertos: ${openPlans.used}/${openPlans.limit} · Esperando você: ${ownerQueue.used}/${ownerQueue.limit}`);
  lines.push(
    ['backlog', 'ideias', 'feito', 'descartado']
      .map((column) => `${label(column)}: ${by(column).length}`)
      .join(' · '),
  );
  if (board.warnings.length > 0) {
    lines.push('', 'Avisos');
    for (const warning of board.warnings) lines.push(`  - ${warning}`);
  }
  return lines.join('\n');
}

export function startOrder(cards) {
  return [...cards].sort((a, b) => {
    if (a.prioridade !== null && b.prioridade !== null) return a.prioridade - b.prioridade || a.id - b.id;
    if (a.prioridade !== null) return -1;
    if (b.prioridade !== null) return 1;
    return a.id - b.id;
  });
}

function section(lines, heading, cards, render) {
  if (cards.length === 0) return;
  lines.push(heading);
  for (const card of cards) lines.push(`  - ${render(card)}`);
  lines.push('');
}

function title(card) {
  return `#${card.id} ${card.titulo}`;
}

function label(column) {
  return column.charAt(0).toUpperCase() + column.slice(1);
}
