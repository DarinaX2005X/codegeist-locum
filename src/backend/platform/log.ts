// Structured logs for `forge logs`. Never log secrets, tokens or whole private payloads.
type Fields = Record<string, unknown>;

function line(level: string, scope: string, fields?: Fields) {
  const out = JSON.stringify({ level, scope, at: new Date().toISOString(), ...(fields || {}) });
  return out.length > 4000 ? out.slice(0, 4000) + '…' : out;
}

export const log = {
  info: (scope: string, fields?: Fields) => console.log(line('info', scope, fields)),
  warn: (scope: string, fields?: Fields) => console.warn(line('warn', scope, fields)),
  error: (scope: string, fields?: Fields) => console.error(line('error', scope, fields)),
};
