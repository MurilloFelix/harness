// Conta os testes pela linha de resumo que cada ferramenta imprime no fim. Soma quando há mais
// de um resumo na saída (o cargo imprime um por crate; o vitest, um por projeto). Saída sem
// resumo conhecido devolve null: aí o comando é comparado só pelo código de saída.

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;

function sum(counts) {
  const result = { passed: 0, failed: 0, skipped: 0, total: 0 };
  for (const count of counts) {
    result.passed += count.passed ?? 0;
    result.failed += count.failed ?? 0;
    result.skipped += count.skipped ?? 0;
    result.total += count.total ?? (count.passed ?? 0) + (count.failed ?? 0) + (count.skipped ?? 0);
  }
  return result;
}

// "3 failed, 2 skipped, 40 passed" e afins: cada número com a palavra que vem depois.
function parts(text, names) {
  const found = {};
  for (const [, number, word] of text.matchAll(/(\d+)\s+([a-z]+)/gi)) {
    const key = names[word.toLowerCase()];
    if (key) found[key] = (found[key] ?? 0) + Number(number);
  }
  return found;
}

const RUNNERS = [
  {
    // node --test e TAP: "ℹ pass 158", "# fail 0".
    name: 'node',
    read(lines) {
      const found = {};
      for (const line of lines) {
        const match = /^\s*(?:ℹ|#)\s+(tests|pass|fail|skipped|todo)\s+(\d+)\s*$/.exec(line);
        if (!match) continue;
        const key = { tests: 'total', pass: 'passed', fail: 'failed', skipped: 'skipped', todo: 'skipped' }[match[1]];
        found[key] = (found[key] ?? 0) + Number(match[2]);
      }
      return found.passed !== undefined || found.failed !== undefined ? [found] : [];
    },
  },
  {
    // cargo test: "test result: ok. 12 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out".
    name: 'cargo',
    read: (lines) =>
      lines
        .map((line) => /test result: \w+\. (\d+) passed; (\d+) failed; (\d+) ignored/.exec(line))
        .filter(Boolean)
        .map(([, passed, failed, ignored]) => ({ passed: Number(passed), failed: Number(failed), skipped: Number(ignored) })),
  },
  {
    // jest: "Tests:       1 failed, 2 skipped, 40 passed, 43 total".
    name: 'jest',
    read: (lines) =>
      lines
        .map((line) => /^\s*Tests:\s+(.*\d+ total)/.exec(line))
        .filter(Boolean)
        .map(([, text]) => parts(text, { passed: 'passed', failed: 'failed', skipped: 'skipped', todo: 'skipped', total: 'total' })),
  },
  {
    // vitest: " Tests  1 failed | 40 passed | 2 skipped (43)".
    name: 'vitest',
    read: (lines) =>
      lines
        .map((line) => /^\s*Tests\s{2,}(.*)\((\d+)\)\s*$/.exec(line))
        .filter(Boolean)
        .map(([, text, total]) => ({ ...parts(text, { passed: 'passed', failed: 'failed', skipped: 'skipped', todo: 'skipped' }), total: Number(total) })),
  },
  {
    // pytest: "===== 40 passed, 1 skipped, 2 failed in 0.12s =====".
    name: 'pytest',
    read: (lines) =>
      lines
        .map((line) => /^=+ (.*\d+ (?:passed|failed|error|errors|skipped).*) in [\d.]+s/.exec(line))
        .filter(Boolean)
        .map(([, text]) => parts(text, { passed: 'passed', failed: 'failed', error: 'failed', errors: 'failed', skipped: 'skipped', xfailed: 'skipped', xpassed: 'passed' })),
  },
  {
    // mocha: "40 passing", "2 failing", "1 pending".
    name: 'mocha',
    read(lines) {
      const found = {};
      for (const line of lines) {
        const match = /^\s*(\d+) (passing|failing|pending)\b/.exec(line);
        if (match) found[{ passing: 'passed', failing: 'failed', pending: 'skipped' }[match[2]]] = Number(match[1]);
      }
      return found.passed !== undefined ? [found] : [];
    },
  },
  {
    // dotnet test: "Failed!  - Failed: 1, Passed: 40, Skipped: 0, Total: 41".
    name: 'dotnet',
    read: (lines) =>
      lines
        .map((line) => /Failed:\s*(\d+), Passed:\s*(\d+), Skipped:\s*(\d+), Total:\s*(\d+)/.exec(line))
        .filter(Boolean)
        .map(([, failed, passed, skipped, total]) => ({ failed: Number(failed), passed: Number(passed), skipped: Number(skipped), total: Number(total) })),
  },
  {
    // go test -v: uma linha "--- PASS:" por teste.
    name: 'go',
    read(lines) {
      const count = (word) => lines.filter((line) => new RegExp(`^\\s*--- ${word}: `).test(line)).length;
      const found = { passed: count('PASS'), failed: count('FAIL'), skipped: count('SKIP') };
      return found.passed + found.failed + found.skipped > 0 ? [found] : [];
    },
  },
];

export function countTests(output) {
  const lines = String(output ?? '').replace(ANSI, '').split(/\r?\n/);
  const counts = [];
  const runners = [];
  for (const runner of RUNNERS) {
    const found = runner.read(lines);
    if (found.length === 0) continue;
    counts.push(...found);
    runners.push(runner.name);
  }
  return counts.length === 0 ? null : { ...sum(counts), runners };
}
