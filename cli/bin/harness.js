#!/usr/bin/env node
import { checkEpicCommand, checkPlanCommand, config, next, round, status, USAGE } from '../src/commands.js';
import { install, setup, update } from '../src/install-command.js';

const commands = { setup, install, update, status, config, 'check-plan': checkPlanCommand, 'check-epic': checkEpicCommand, next, round };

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

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`harness: ${error.message}`);
  process.exitCode = 1;
}
