#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { loadBoard } from '../src/board.js';
import { formatBoard, startOrder } from '../src/format.js';

const USAGE = `Uso: harness <comando> [opções]

Comandos:
  status    Mostra o quadro com as colunas calculadas. Não altera nada.

Opções de status:
  --json      Saída em JSON, para os agentes e a página do quadro
  --no-gh     Não consulta os PRs no GitHub
  --repo <p>  Pasta do projeto (padrão: a pasta atual)`;

const commands = { status };

function main(argv) {
  const [name, ...rest] = argv;
  if (!name || name === '--help' || name === '-h') {
    console.log(USAGE);
    return 0;
  }
  const command = commands[name];
  if (!command) {
    console.error(`Comando desconhecido: ${name}\n\n${USAGE}`);
    return 2;
  }
  return command(rest);
}

function status(args) {
  const { values } = parseArgs({
    args,
    options: {
      json: { type: 'boolean', default: false },
      'no-gh': { type: 'boolean', default: false },
      repo: { type: 'string', default: process.cwd() },
    },
  });
  const board = loadBoard(values.repo, { useGitHub: !values['no-gh'] });
  if (values.json) {
    const start = startOrder(board.cards.filter((card) => card.column === 'start')).map((card) => card.id);
    console.log(JSON.stringify({ ...board, startOrder: start }, null, 2));
  } else {
    console.log(formatBoard(board));
  }
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`harness: ${error.message}`);
  process.exitCode = 1;
}
