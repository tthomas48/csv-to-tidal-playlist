import fs from 'node:fs';
import path from 'node:path';

/**
 * Load `.env` from `dir` into `process.env` without overriding existing variables.
 * Supports `KEY=value`, optional `export ` prefix, `#` comments, and simple quoted values.
 */
export function loadEnvFile(dir = process.cwd()): void {
  const file = path.join(dir, '.env');
  let content: string;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  if (content.charCodeAt(0) === 0xfeff) {
    content = content.slice(1);
  }
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.replace(/^\s*export\s+/i, '').trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let val = line.slice(eq + 1).trim();
    val = stripOuterQuotes(val);
    process.env[key] = val;
  }
}

function stripOuterQuotes(val: string): string {
  if (val.length < 2) return val;
  const a = val[0];
  const b = val[val.length - 1];
  if ((a === '"' && b === '"') || (a === "'" && b === "'")) {
    return val.slice(1, -1);
  }
  return val;
}
