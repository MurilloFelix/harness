import { field, headingLines, linesOutsideFences, section, topLevelItems } from './markdown.js';
import { planStatus } from './slice.js';
import { planChangedSinceApproval } from './edits.js';

// Confere a forma do plan.md pelo `.harness/plans/_template.md`, antes de ele ir para a crítica.
// Só a forma: se o conteúdo faz sentido é trabalho do plan-critic.
//
// `fileInfo(caminho)` devolve `{ lines }` de um arquivo do projeto, ou null se ele não existe.

const REQUIRED_SECTIONS = [
  'Objetivo',
  'Fora de escopo',
  'Desenho',
  'Passos',
  'Critérios de aceite',
  'Riscos',
  'Decisões para o dono',
  'Inferências',
  'Emendas',
];

const TEMPLATE_MARKERS = [
  '<passo>',
  '<critério>',
  '<comando exato>',
  '<o que foi assumido>',
  '<arquivo>',
  '<decisão>',
  '<o que pode dar errado',
  '<função, tipo ou padrão de busca>',
];

const LARGE_FILE_LINES = 300;
// O plano é lido por todos os subagentes da fatia, e relido a cada turno de cada um: o tamanho
// dele multiplica o custo do resto (no Zen, 53 KB em média, para cards de uma tela). Acima disto,
// um aviso. As *Respostas às críticas* ficam de fora: crescem a cada rodada e servem de mapa.
export const PLAN_TARGET_KB = 20;
export const DESIGN_TARGET_KB = 10;

export function checkPlan(plan, { fileInfo = () => null } = {}) {
  const errors = [];
  const warnings = [];
  const lines = linesOutsideFences(plan);

  checkHeader(plan, errors);
  if (planChangedSinceApproval(plan)) errors.push('o plano mudou depois da aprovação, fora das Emendas (o hash da Aprovação não bate): volte o texto ou registre a mudança como emenda');
  const missing = REQUIRED_SECTIONS.filter((title) => !headingLines(lines, 2, title));
  for (const title of missing) errors.push(`falta a seção "## ${title}"`);
  checkMarkers(lines, errors);
  checkSteps(headingLines(lines, 2, 'Passos'), errors);
  checkCriteria(headingLines(lines, 2, 'Critérios de aceite'), errors, warnings);
  checkInferences(headingLines(lines, 2, 'Inferências'), errors);
  checkReadPoints(headingLines(lines, 3, 'Onde ler'), headingLines(lines, 2, 'Desenho'), fileInfo, errors, warnings);
  checkSize(plan, warnings);

  return { errors, warnings };
}

export function planSize(plan) {
  const kb = (text) => Buffer.byteLength(text ?? '', 'utf8') / 1024;
  return { plan: kb(plan) - kb(section(plan, 'Respostas às críticas')), design: kb(section(plan, 'Desenho')) };
}

function checkSize(plan, warnings) {
  const size = planSize(plan);
  const round = (value) => Math.round(value);
  if (size.plan > PLAN_TARGET_KB) {
    warnings.push(`plano longo: ${round(size.plan)} KB sem as Respostas às críticas (alvo: até ${PLAN_TARGET_KB} KB). Todo subagente lê o plano a cada turno: diga o que muda e onde, sem copiar código nem o texto inteiro dos documentos`);
  }
  if (size.design > DESIGN_TARGET_KB) {
    warnings.push(`Desenho longo: ${round(size.design)} KB (alvo: até ${DESIGN_TARGET_KB} KB). Interfaces e regras, não o código linha a linha; o texto novo de um documento, numa frase com a regra, e o implementador escreve`);
  }
}

function checkHeader(plan, errors) {
  if (planStatus(plan) === null) errors.push('"Status" vazio ou com o texto do modelo: escolha um dos valores');
  const date = field(plan, 'Data');
  if (!date || date.includes('AAAA')) errors.push('"Data" sem preencher');
  const card = field(plan, 'Card');
  if (!card || card.includes('<id>')) errors.push('"Card" sem o link do card');
  const track = field(plan, 'Trilha');
  if (!track || track.includes('<')) errors.push('"Trilha" sem preencher: com quem implementa junto, com quem conflita, arquivos comuns');
}

function checkMarkers(lines, errors) {
  for (const { text, number } of lines) {
    const marker = TEMPLATE_MARKERS.find((candidate) => text.includes(candidate));
    if (marker) errors.push(`linha ${number}: marcador do modelo sem preencher (${marker})`);
  }
}

function checkSteps(lines, errors) {
  if (!lines) return;
  if (!lines.some(({ text }) => /^\d+\.\s+\S/.test(text))) errors.push('"Passos" sem nenhum passo numerado');
}

function checkCriteria(lines, errors, warnings) {
  if (!lines) return;
  const seen = new Set();
  let kind = null;
  const items = [];
  for (const line of lines) {
    const heading = /^### ([AIEM])\b/.exec(line.text);
    if (heading) kind = heading[1];
    const item = /^- \*\*([AIEM])(\d+):\*\*/.exec(line.text);
    if (item) items.push({ id: `${item[1]}${item[2]}`, letter: item[1], kind, line });
  }
  const blocks = new Map(topLevelItems(lines).map((block) => [block.first.number, block.text]));
  if (items.length === 0) errors.push('"Critérios de aceite" sem nenhum critério com id (A1, I1, E1, M1)');

  for (const { id, letter, kind: under, line } of items) {
    const block = blocks.get(line.number) ?? line.text;
    if (seen.has(id)) errors.push(`${id}: id repetido`);
    seen.add(id);
    if (under && under !== letter) errors.push(`${id}: está na subseção ${under}, mas o id é de ${letter}`);
    if (letter === 'A' && !/Comando:\s*\S/.test(block)) errors.push(`${id}: falta "Comando:"`);
    else if (letter === 'A' && !/Comando:.*`[^`]+`/.test(block)) {
      warnings.push(`${id}: "Comando:" sem comando entre crases; confirme que o verificador consegue rodar exatamente o que está escrito`);
    }
    if (letter === 'A' && !/Esperado:\s*\S/.test(block)) errors.push(`${id}: falta "Esperado:"`);
    if (letter === 'I' && !/Onde:\s*\S/.test(block)) errors.push(`${id}: falta "Onde:"`);
    if (letter === 'E' && !/Passos:\s*\S/.test(block)) errors.push(`${id}: falta "Passos:", o que o verificador faz no Ambiente da IA`);
    if (letter === 'E' && !/Esperado:\s*\S/.test(block)) errors.push(`${id}: falta "Esperado:", o que a evidência tem de mostrar`);
    if (letter === 'E' && !/Evidência:\s*\S/.test(block)) errors.push(`${id}: falta "Evidência:" (print, log ou gif)`);
    if (letter === 'M' && !/Esperado:\s*\S/.test(block)) errors.push(`${id}: falta "Esperado:", o que o dono vê quando deu certo`);
  }
}

function checkInferences(lines, errors) {
  if (!lines) return;
  const seen = new Set();
  for (const block of topLevelItems(lines)) {
    const id = /^- \*\*(INF\d+):\*\*/.exec(block.first.text)?.[1];
    if (!id) continue;
    if (seen.has(id)) errors.push(`${id}: id repetido`);
    seen.add(id);
    if (!/Base:\s*\S/.test(block.text)) errors.push(`${id}: falta "Base:", de onde veio a suposição`);
    if (!/Se estiver errado:\s*\S/.test(block.text)) errors.push(`${id}: falta "Se estiver errado:"`);
  }
}

function checkReadPoints(lines, designLines, fileInfo, errors, warnings) {
  if (!lines) {
    errors.push('falta a subseção "### Onde ler" no Desenho');
    return;
  }
  const points = topLevelItems(lines).filter((block) => /^- `[^`]+`/.test(block.first.text));
  if (points.length === 0) {
    errors.push('"Onde ler" sem nenhum ponto (- `arquivo`: `símbolo`: motivo)');
    return;
  }
  // O Desenho sem o próprio Onde ler: o arquivo novo tem de estar no resto do desenho.
  const readNumbers = new Set(lines.map(({ number }) => number));
  const design = (designLines ?? [])
    .filter(({ number }) => !readNumbers.has(number))
    .map(({ text }) => text)
    .join('\n');
  // O símbolo pode estar na mesma linha ou nos subitens recuados do ponto.
  for (const { first, text } of points) {
    const file = /^- `([^`]+)`/.exec(first.text)[1];
    const symbols = [...text.matchAll(/`([^`]+)`/g)].length - 1;
    if (file.includes('<')) continue;
    const info = fileInfo(file);
    if (info === null) {
      if (!design.includes(file)) warnings.push(`Onde ler: \`${file}\` não existe e não aparece no Desenho como arquivo novo`);
    } else if (info.lines > LARGE_FILE_LINES && symbols < 1) {
      warnings.push(`Onde ler: \`${file}\` tem ${info.lines} linhas e não diz a função, o tipo ou o padrão de busca`);
    }
  }
}
