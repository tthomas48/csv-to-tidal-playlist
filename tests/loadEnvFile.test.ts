import { expect } from 'chai';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadEnvFile } from '../src/loadEnvFile.js';

describe('loadEnvFile', () => {
  it('loads KEY=value without overriding existing env', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'env-'));
    await fs.writeFile(path.join(dir, '.env'), 'TIDAL_CLIENT_ID=fromfile\n', 'utf8');
    process.env.TIDAL_CLIENT_ID = 'fromshell';
    loadEnvFile(dir);
    expect(process.env.TIDAL_CLIENT_ID).to.equal('fromshell');
    delete process.env.TIDAL_CLIENT_ID;
    loadEnvFile(dir);
    expect(process.env.TIDAL_CLIENT_ID).to.equal('fromfile');
    delete process.env.TIDAL_CLIENT_ID;
  });

  it('ignores missing file', () => {
    loadEnvFile(path.join(os.tmpdir(), 'no-such-dir-' + Math.random().toString(16).slice(2)));
  });
});
