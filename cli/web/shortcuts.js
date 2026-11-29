// Os atalhos de teclado. `g` e uma letra navega; o resto é uma tecla só. Com um card aberto,
// só valem os que fazem sentido nele (trocar de aba, a ajuda, sair navegando).

export const GOTO = { t: 'todos', i: 'inicio', q: 'quadro', e: 'epicos', v: 'visao' };

export const SHORTCUTS = [
  { group: 'Navegar', keys: ['g', 't'], label: 'Todos os projetos' },
  { group: 'Navegar', keys: ['g', 'i'], label: 'Início' },
  { group: 'Navegar', keys: ['g', 'q'], label: 'Quadro' },
  { group: 'Navegar', keys: ['g', 'e'], label: 'Épicos' },
  { group: 'Navegar', keys: ['g', 'v'], label: 'Visão' },
  { group: 'Quadro', keys: ['/'], label: 'Filtrar os cards' },
  { group: 'Quadro', keys: ['n'], label: 'Anotar uma ideia nova' },
  { group: 'Quadro', keys: ['i'], label: 'Abrir ou fechar as ideias' },
  { group: 'Card aberto', keys: ['['], label: 'Aba anterior' },
  { group: 'Card aberto', keys: [']'], label: 'Próxima aba' },
  { group: 'Em qualquer lugar', keys: ['Esc'], label: 'Fechar o card, a gaveta ou esta ajuda' },
  { group: 'Em qualquer lugar', keys: ['?'], label: 'Mostrar ou esconder esta ajuda' },
];

// O que uma tecla faz, dado o `g` pendente e se há um card aberto. Devolve a ação (ou null)
// e se o `g` continua pendente.
export function shortcutAction(key, { pending = false, cardOpen = false } = {}) {
  if (pending) return { action: GOTO[key] ? { type: 'view', view: GOTO[key] } : null, pending: false };
  if (key === 'g') return { action: null, pending: true };
  if (key === '?') return { action: { type: 'help' }, pending: false };
  if (cardOpen) {
    if (key === '[') return { action: { type: 'tab', step: -1 }, pending: false };
    if (key === ']') return { action: { type: 'tab', step: 1 }, pending: false };
    return { action: null, pending: false };
  }
  const board = { '/': 'filter', n: 'new-idea', i: 'ideas' }[key];
  return { action: board ? { type: 'board', name: board } : null, pending: false };
}

// Teclas digitadas num campo, ou com Ctrl/Alt/Cmd, são do campo e do navegador.
export function ignoresShortcuts(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) return true;
  const target = event.target;
  return Boolean(target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable));
}
