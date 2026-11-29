import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createGit } from './git.js';
import { today } from './edits.js';
import { addIssue, formatIssue, issuesFile, parseIssues, searchIssues } from './issues.js';

const LIMIT = 5;

// harness issues                    o índice: id, título e tags
// harness issues search <termos>    as entradas que batem, das mais para as menos parecidas
// harness issues add "Título" --signature "..." --cause "..." --solution "..." [--tags a,b]
export function issues(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      repo: { type: 'string', default: process.cwd() },
      json: { type: 'boolean', default: false },
      all: { type: 'boolean', default: false },
      signature: { type: 'string' },
      cause: { type: 'string' },
      solution: { type: 'string' },
      tags: { type: 'string' },
      project: { type: 'string' },
    },
  });
  const [sub, ...rest] = positionals;
  const file = issuesFile();
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const entries = parseIssues(current);

  if (sub === 'add') {
    const { entry, text } = addIssue(current, {
      title: rest.join(' '),
      signature: values.signature,
      cause: values.cause,
      solution: values.solution,
      tags: values.tags ?? '',
      project: values.project ?? projectName(values.repo),
      date: today(),
    });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    console.log(values.json ? JSON.stringify(entry, null, 2) : `${entry.id} registrado em ${file}: ${entry.title}`);
    return 0;
  }

  if (sub === 'search') {
    if (rest.length === 0) throw new Error('uso: harness issues search <termos> (trechos da mensagem de erro, ferramenta, SO)');
    const found = searchIssues(entries, rest);
    const shown = values.all ? found : found.slice(0, LIMIT);
    if (values.json) {
      console.log(JSON.stringify(shown, null, 2));
      return 0;
    }
    if (shown.length === 0) {
      console.log(`Nada parecido na memória de erros (${entries.length} entrada(s)). Se resolver com investigação, registre: harness issues add "Título" --signature ... --cause ... --solution ...`);
      return 0;
    }
    console.log(shown.map(formatIssue).join('\n\n'));
    if (found.length > shown.length) console.log(`\n(+${found.length - shown.length} com menos termos em comum; --all mostra todas)`);
    return 0;
  }

  if (sub !== undefined) throw new Error(`uso: harness issues [search <termos> | add "Título" --signature ... --cause ... --solution ...]`);
  if (values.json) {
    console.log(JSON.stringify(entries.map(({ id, title, tags, project }) => ({ id, title, tags, project })), null, 2));
    return 0;
  }
  if (entries.length === 0) {
    console.log(`A memória de erros está vazia (${file}).`);
    return 0;
  }
  console.log(entries.map((entry) => `${entry.id}  ${entry.title}${entry.tags.length ? `  [${entry.tags.join(', ')}]` : ''}${entry.project ? `  (${entry.project})` : ''}`).join('\n'));
  return 0;
}

// O nome do projeto onde o erro aconteceu: a pasta do checkout principal, se for um repositório.
function projectName(dir) {
  try {
    return path.basename(createGit(dir).mainWorktree());
  } catch {
    return '';
  }
}
