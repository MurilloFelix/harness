import { parseArgs } from 'node:util';
import { EditError } from './edits.js';
import { performAction } from './owner-actions.js';

// `harness approve` e `harness move`: o que o tech lead roda quando o dono decide no chat
// ("aprovo o plano do 31", "libera o 40"), para a aprovação sair com a data e o hash.

export function approve(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, amendment: { type: 'string' }, auto: { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1 || (values.auto && values.amendment)) throw new Error('uso: harness approve <card> [--amendment E1 | --auto]');
  const action = values.amendment
    ? { type: 'approve-amendment', id: positionals[0], amendment: values.amendment.toUpperCase() }
    : { type: 'approve-plan', id: positionals[0], auto: values.auto };
  return run(values.repo, action);
}

export function move(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, epic: { type: 'string' } },
  });
  // `--epic <slug> start`: libera o épico inteiro (os cards dele no Backlog).
  if (values.epic) {
    if (positionals.length !== 1 || positionals[0] !== 'start') throw new Error('uso: harness move --epic <slug> start');
    return run(values.repo, { type: 'release-epic', epic: values.epic });
  }
  if (positionals.length !== 2) throw new Error('uso: harness move <card> <ideias|backlog|start|descartado> | harness move --epic <slug> start');
  return run(values.repo, { type: 'move', id: positionals[0], column: positionals[1] });
}

function run(repo, action) {
  try {
    const { file, message } = performAction(repo, action);
    console.log(`${message}\n  ${file}\nNão commitei: é uma edição do dono, que o tech lead commita no ciclo seguinte.`);
    return 0;
  } catch (error) {
    if (!(error instanceof EditError)) throw error;
    console.error(`Não gravei: ${error.message}`);
    return 1;
  }
}
