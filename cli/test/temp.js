import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Uma pasta temporária nova, pelo caminho real. No Windows, a pasta temporária pode vir no
// nome curto (`C:\Users\RUNNER~1\...`, como nos runners do GitHub Actions), e o git devolve
// o caminho longo dos worktrees: sem resolver, os caminhos esperados nos testes não batem.
export function makeTemp(prefix) {
  return fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}
