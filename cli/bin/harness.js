#!/usr/bin/env node
import { checkPlanCommand, config, next, status, USAGE } from '../src/commands.js';

const commands = { status, config, 'check-plan': checkPlanCommand, next };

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
