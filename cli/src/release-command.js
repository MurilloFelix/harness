import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, openProject } from './board.js';
import { pilotBlocked } from './pilot.js';
import { releaseTest, renderReleaseTest, withReleaseTest } from './release.js';

export const RELEASE_TEST_USAGE = 'uso: harness release-test [<card de release> --write] [--json]';

// `harness release-test`: o que o dono testa e revisa no release do modo piloto. Sem card,
// mostra; com o card de release e `--write`, grava as seções no card (na integração, que o
// tech lead commita como qualquer mudança do quadro), guardando o que o dono já marcou.
export function releaseTestCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, write: { type: 'boolean', default: false }, json: { type: 'boolean', default: false } },
  });
  if (positionals.length > 1 || (values.write && positionals.length !== 1)) throw new Error(RELEASE_TEST_USAGE);
  const project = openProject(values.repo);
  const blocked = pilotBlocked(project.params, project.layout);
  if (blocked) throw new Error(`não há teste do release aqui: ${blocked}`);
  const git = project.git;
  const changed = git?.changedFiles(project.params.stable, project.params.integration) ?? null;
  if (changed === null) throw new Error(`não consegui comparar ${project.params.stable} com ${project.params.integration}: as duas branches existem nesta máquina?`);
  const test = releaseTest(project, changed);

  if (values.json) {
    console.log(JSON.stringify(test, null, 2));
    return 0;
  }
  if (!values.write) {
    console.log(renderReleaseTest(test));
    return 0;
  }
  const card = findCard(project, Number(positionals[0]));
  if (card.tipo !== 'release') throw new Error(`#${card.id} não é um card de release (tipo: ${card.tipo})`);
  const file = path.join(project.root, card.cardFile);
  fs.writeFileSync(file, withReleaseTest(fs.readFileSync(file, 'utf8'), test));
  console.log(`Teste do release gravado em #${card.id}: ${test.items.length} item(ns) manual(is) e ${test.decisions.length} decisão(ões) do piloto.\n  ${file}\nCommite na integração como chore(quadro).`);
  return 0;
}
