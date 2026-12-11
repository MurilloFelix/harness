import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { createServer, projectList, registeredProjects } from './server.js';

const DEFAULT_PORT = 4317;
const TRIES = 10;

export function web(args) {
  const { values } = parseArgs({
    args,
    options: {
      repo: { type: 'string', default: process.cwd() },
      port: { type: 'string' },
      'no-open': { type: 'boolean', default: false },
      'no-gh': { type: 'boolean', default: false },
      all: { type: 'boolean', default: false },
    },
  });
  const projects = values.all ? registeredProjects(values.repo) : projectList(values.repo);
  const server = createServer({ projects, useGitHub: !values['no-gh'] });
  const first = values.port ? Number(values.port) : DEFAULT_PORT;
  listen(server, first, values.port ? 1 : TRIES, (port) => {
    const url = `http://127.0.0.1:${port}/`;
    console.log(`Quadro do Harness em ${url} (${projects.length} projeto(s)). Ctrl+C para parar.`);
    if (!values['no-open']) openBrowser(url);
  });
  return new Promise(() => {});
}

// Porta ocupada: tenta as seguintes, para mais de um quadro poder ficar aberto.
function listen(server, port, tries, ready) {
  server.once('error', (error) => {
    if (error.code === 'EADDRINUSE' && tries > 1) return listen(server, port + 1, tries - 1, ready);
    console.error(`harness: não consegui abrir a porta ${port} (${error.code})`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => ready(server.address().port));
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
