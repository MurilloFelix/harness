#!/usr/bin/env node
import { checkEpicCommand, checkPlanCommand, config, next, pruneCommand, round, status, USAGE } from '../src/commands.js';
import { install, setup, update } from '../src/install-command.js';
import { web } from '../src/web/command.js';
import { usage } from '../src/usage-command.js';
import { issues } from '../src/issues-command.js';
import { baseline, regression } from '../src/baseline-command.js';
import { prompt } from '../src/prompt.js';
import { approve, move } from '../src/owner-command.js';
import { guardCommand } from '../src/guard.js';
import { mergeCommand } from '../src/merge-command.js';
import { runCommand } from '../src/run-command.js';
import { riskCommand } from '../src/risk.js';
import { releaseTestCommand } from '../src/release-command.js';

const commands = { setup, install, update, web, approve, move, status, config, 'check-plan': checkPlanCommand, 'check-epic': checkEpicCommand, next, round, usage, merge: mergeCommand, run: runCommand, risk: riskCommand, 'release-test': releaseTestCommand, prune: pruneCommand, issues, baseline, regression, prompt, guard: guardCommand };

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
  const result = main(process.argv.slice(2));
  // O `web` devolve uma promessa que não termina: o servidor fica no ar até o Ctrl+C.
  if (typeof result === 'number') process.exitCode = result;
} catch (error) {
  console.error(`harness: ${error.message}`);
  process.exitCode = 1;
}
