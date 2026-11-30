/**
 * Structured JSON logger with no platform dependency, so the services run unchanged on
 * Cloud Functions (which parses `severity`) and on Vercel (which keeps stdout/stderr).
 * Never log evidence text, attachment bytes or tokens (TRD §18.1).
 */
type Fields = Record<string, unknown>;

function write(severity: 'INFO' | 'WARNING' | 'ERROR', message: string, fields: Fields = {}) {
  const line = JSON.stringify({ severity, message, ...fields });
  if (severity === 'INFO') console.log(line);
  else console.error(line);
}

export const logger = {
  info: (message: string, fields?: Fields) => write('INFO', message, fields),
  warn: (message: string, fields?: Fields) => write('WARNING', message, fields),
  error: (message: string, fields?: Fields) => write('ERROR', message, fields),
};
