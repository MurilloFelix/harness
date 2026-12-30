import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, openProject } from './board.js';
import { section } from './markdown.js';

export const RISK_USAGE = 'uso: harness risk <card> [--write] [--json]';
export const SIZES = ['pequeno', 'normal'];

// Até este tamanho, o *O que entrega* cabe num card pequeno: uma mudança que se lê de uma vez.
export const SMALL_DELIVERY_CHARS = 600;

// O que nunca vai sem plano e crítica, mesmo num card curto: dado do usuário, segurança, contrato
// com outro sistema e o que pede uma escolha do dono. A lista erra para o lado da fatia.
const RED_FLAGS = [
  [/migra|schema|esquema|banco de dados|dados? (do|de) usu[aá]rio/i, 'mexe em dado guardado do usuário'],
  [/apag|exclu|delet|remov[ea] (os|as|o|a|todos|todas)/i, 'apaga ou remove algo do usuário'],
  [/permiss|seguran|token|senha|credencial|autentic|login/i, 'toca segurança, permissão ou credencial'],
  [/sincroniz|backup|importa|exporta/i, 'move dados entre lugares'],
  [/api nova|nova api|muda a api|endpoint novo|novo endpoint|webhook|protocolo/i, 'muda um contrato com outro sistema'],
  [/prot[oó]tip|dire[cç][aã]o visual|escolha do dono|o dono escolhe/i, 'pede uma escolha do dono'],
];

// O caminho do card: `leve` (sem plano nem crítica: o implementador trabalha a partir do card e o
// verificador confere o que ele entrega) ou `fatia`. Regra fixa, sem IA: o campo `tamanho` do
// card manda quando preenchido; senão, o card é leve se for curto, cobrir no máximo um requisito
// e não tocar nada da lista acima.
export function classify(card, text) {
  if (card.tipo !== 'fatia') return { path: card.tipo, reasons: [`tipo ${card.tipo}: não passa pela regra`] };
  if (card.tamanho === 'normal') return { path: 'fatia', reasons: ['tamanho: normal no card'] };
  if (card.tamanho === 'pequeno') return { path: 'leve', reasons: ['tamanho: pequeno no card'] };
  const delivery = (section(text, 'O que entrega') ?? '').trim();
  const reasons = [];
  if (!delivery) reasons.push('o card não tem "O que entrega"');
  else if (delivery.length > SMALL_DELIVERY_CHARS) reasons.push(`"O que entrega" com ${delivery.length} caracteres (pequeno: até ${SMALL_DELIVERY_CHARS})`);
  if (card.cobre.length > 1) reasons.push(`cobre ${card.cobre.length} requisitos (${card.cobre.join(', ')})`);
  const words = `${card.titulo ?? ''}\n${delivery}\n${section(text, 'Notas') ?? ''}`;
  for (const [pattern, why] of RED_FLAGS) {
    const hit = pattern.exec(words);
    if (hit) reasons.push(`${why} ("${hit[0]}")`);
  }
  if (reasons.length > 0) return { path: 'fatia', reasons };
  return { path: 'leve', reasons: [`curto, ${card.cobre.length ? `cobre só ${card.cobre[0]}` : 'sem requisito'} e sem nada que peça plano`] };
}

// Grava o `tamanho` no card, guardando o comentário da linha. Sem a linha (card antigo), ela
// entra depois do `tipo`.
export function setCardSize(text, size) {
  if (!SIZES.includes(size)) throw new Error(`tamanho "${size}" desconhecido (${SIZES.join(' | ')})`);
  if (/^tamanho:/m.test(text)) return text.replace(/^tamanho:[^\S\r\n]*[^\s#]*([^\r\n]*)$/m, (_, rest) => `tamanho: ${size}${/#\s.*$/.exec(rest) ? ` ${/#\s.*$/.exec(rest)[0]}` : ''}`);
  return text.replace(/^(tipo:[^\r\n]*)(\r?\n)/m, (_, line, eol) => `${line}${eol}tamanho: ${size}${eol}`);
}

export function riskCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, write: { type: 'boolean', default: false }, json: { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1) throw new Error(RISK_USAGE);
  const project = openProject(values.repo);
  const card = findCard(project, Number(positionals[0]));
  const file = path.join(project.root, card.cardFile);
  const text = fs.readFileSync(file, 'utf8');
  const result = classify(card, text);
  const size = result.path === 'leve' ? 'pequeno' : result.path === 'fatia' ? 'normal' : null;
  const write = values.write && size && card.tamanho !== size;
  if (write) fs.writeFileSync(file, setCardSize(text, size));

  if (values.json) {
    console.log(JSON.stringify({ card: card.id, ...result, tamanho: size, written: Boolean(write) }, null, 2));
    return 0;
  }
  const label = { leve: 'card pequeno: sem plano nem crítica', fatia: 'fatia: plano e crítica' }[result.path] ?? result.path;
  console.log(`#${card.id} ${card.titulo}: ${label}`);
  for (const reason of result.reasons) console.log(`  - ${reason}`);
  if (write) console.log(`  tamanho: ${size} gravado no card (commite na integração como chore(quadro))`);
  return 0;
}
