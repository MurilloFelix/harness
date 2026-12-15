// O filtro do quadro: palavras soltas procuram no id, no título, no épico, nas tags e no tipo;
// `chave:valor` filtra por campo. Valor com espaço vai entre aspas (`épico:"meu épico"`).
// Chaves iguais somam (tag:a tag:b = a OU b); chaves diferentes restringem (E).

export const FILTER_KEYS = {
  epico: 'epico',
  tag: 'tag',
  tags: 'tag',
  tipo: 'tipo',
  prioridade: 'prioridade',
  prio: 'prioridade',
};

export const KEY_LABELS = { epico: 'épico', tag: 'tag', tipo: 'tipo', prioridade: 'prioridade' };

function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

// Separa o texto em chips (`chave:valor` de chave conhecida) e palavras soltas.
export function parseFilter(text) {
  const chips = [];
  const words = [];
  for (const match of String(text ?? '').matchAll(/(\S+?):"([^"]*)"?|"([^"]*)"?|(\S+)/g)) {
    const [, quotedKey, quotedValue, quotedWord, plain] = match;
    if (quotedKey !== undefined) {
      const key = FILTER_KEYS[fold(quotedKey)];
      if (key && quotedValue.trim()) chips.push({ key, value: quotedValue.trim() });
      else if (!key) words.push(`${quotedKey}:${quotedValue}`);
      continue;
    }
    if (quotedWord !== undefined) {
      if (quotedWord.trim()) words.push(quotedWord.trim());
      continue;
    }
    const pair = /^([^:]+):(.+)$/.exec(plain);
    const key = pair && FILTER_KEYS[fold(pair[1])];
    if (key) chips.push({ key, value: pair[2] });
    else words.push(plain);
  }
  return { chips, words };
}

// Um chip de volta para texto, com aspas se o valor tiver espaço.
export function chipText({ key, value }) {
  return `${KEY_LABELS[key] ?? key}:${/\s/.test(value) ? `"${value}"` : value}`;
}

function chipMatches(card, { key, value }) {
  const wanted = fold(value);
  if (key === 'epico') return wanted === '-' || wanted === 'sem' ? !card.epico : fold(card.epico).startsWith(wanted);
  if (key === 'tag') return (card.tags ?? []).some((tag) => fold(tag).startsWith(wanted));
  if (key === 'tipo') return fold(card.tipo).startsWith(wanted);
  if (key === 'prioridade') {
    if (wanted === '-' || wanted === 'sem') return card.prioridade === null || card.prioridade === undefined;
    return String(card.prioridade ?? '') === wanted;
  }
  return true;
}

// O card passa se cada chave tiver pelo menos um chip que bate e se todas as palavras
// aparecerem em algum lugar dele.
export function matchesFilter(card, { chips = [], words = [] }) {
  const byKey = new Map();
  for (const chip of chips) byKey.set(chip.key, [...(byKey.get(chip.key) ?? []), chip]);
  for (const group of byKey.values()) if (!group.some((chip) => chipMatches(card, chip))) return false;
  if (words.length === 0) return true;
  const haystack = fold([`#${card.id}`, card.titulo, card.epico, ...(card.tags ?? []), card.tipo, card.ticket].filter(Boolean).join(' '));
  return words.every((word) => haystack.includes(fold(word)));
}

export function isEmptyFilter({ chips = [], words = [] }) {
  return chips.length === 0 && words.length === 0;
}
