// O install do modo silencioso faz o primeiro commit na `.harness/` com a identidade do git
// da máquina. Num CI, ou numa máquina sem `user.name`, ela não existe e o commit não sai:
// os testes que esperam o commit rodam com uma identidade só deles.
const IDENTITY = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

export function withGitIdentity(fn) {
  const previous = Object.fromEntries(Object.keys(IDENTITY).map((key) => [key, process.env[key]]));
  Object.assign(process.env, IDENTITY);
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
