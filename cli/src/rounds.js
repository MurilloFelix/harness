// Nome do próximo arquivo de rodada na pasta da fatia. Nenhuma rodada é sobrescrita: o
// próximo número é 1 + o maior que já existe.

export function nextRound(files, kind, amendment = null) {
  const prefix = roundPrefix(kind, amendment);
  const pattern = new RegExp(`^${prefix}(\\d+)\\.md$`);
  const last = files.reduce((max, name) => {
    const match = pattern.exec(name);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}${last + 1}.md`;
}

function roundPrefix(kind, amendment) {
  if (kind === 'verification') {
    if (amendment) throw new Error('verificação não tem rodada por emenda');
    return 'verification-r';
  }
  if (kind !== 'critique') throw new Error(`tipo de rodada desconhecido: ${kind} (use critique ou verification)`);
  if (!amendment) return 'critique-r';
  if (!/^E\d+$/i.test(amendment)) throw new Error(`emenda inválida: ${amendment} (use E1, E2...)`);
  return `critique-${amendment.toLowerCase()}-r`;
}
