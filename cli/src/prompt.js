import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parseFrontMatter } from './frontmatter.js';
import { createGit } from './git.js';
import { layoutOf, projectDir } from './layout.js';

// Os comandos (`.claude/commands`) e os agentes (`.claude/agents`) do Harness são Markdown
// comum: o que muda de uma ferramenta para outra é só como eles são chamados. Fora do Claude
// Code (Codex, Cursor, uma sessão nova), `harness prompt <nome>` imprime o texto pronto para
// colar, com o que o dono disse no lugar de $ARGUMENTS.

const KINDS = [
  ['commands', 'comando'],
  ['agents', 'agente'],
];

export function listPrompts(root) {
  const found = [];
  for (const [folder, kind] of KINDS) {
    const dir = path.join(root, '.claude', folder);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.md')).sort()) {
      const { data } = parseFrontMatter(fs.readFileSync(path.join(dir, file), 'utf8'));
      found.push({ name: file.slice(0, -3), kind, file: path.join(dir, file), description: data.description ?? '' });
    }
  }
  return found;
}

// O corpo sem o front matter. No comando, o pedido entra no lugar de $ARGUMENTS; no agente,
// que não tem esse marcador, vai no fim, como a entrada dele.
export function renderPrompt(text, kind, request) {
  const { body } = parseFrontMatter(text);
  const said = request.trim();
  if (kind === 'comando') return body.replace(/\$ARGUMENTS/g, said || '(nada)').trim();
  return said ? `${body.trim()}\n\n## Pedido\n\n${said}` : body.trim();
}

export function prompt(args) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { repo: { type: 'string', default: process.cwd() } } });
  const start = projectDir(values.repo);
  const root = layoutOf(start).workspace ? start : createGit(start).topLevel();
  const prompts = listPrompts(root);
  const [name, ...rest] = positionals;
  if (!name) {
    if (prompts.length === 0) throw new Error(`não achei .claude/commands nem .claude/agents em ${root}: o Harness está instalado aqui?`);
    const width = Math.max(...prompts.map((entry) => entry.name.length));
    console.log('Comandos e agentes do Harness, para usar em qualquer agente: harness prompt <nome> [o que o dono disse]\n');
    for (const entry of prompts) console.log(`  ${entry.name.padEnd(width)}  ${entry.kind.padEnd(8)} ${entry.description.split('. ')[0]}`);
    return 0;
  }
  // "/cycle" vira "cycle"; no Git Bash, o /cycle chega como caminho (C:/Program Files/Git/cycle).
  const wanted = name.split(/[\\/]/).pop();
  const entry = prompts.find((candidate) => candidate.name === wanted);
  if (!entry) throw new Error(`não existe o comando nem o agente "${name}" (rode harness prompt para ver a lista)`);
  console.log(renderPrompt(fs.readFileSync(entry.file, 'utf8'), entry.kind, rest.join(' ')));
  return 0;
}
