import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const npm = process.env.npm_execpath;

test('npm rejects a fresh release and resolves a range to an older release', {
  skip: npm ? false : 'Run npm test to supply the npm CLI path',
}, async t => {
  const fixture = await mkdtemp(join(tmpdir(), 'labs-npm-policy-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  await copyFile(new URL('../.npmrc', import.meta.url), join(fixture, '.npmrc'));
  await writeFile(join(fixture, 'package.json'), '{"name":"npm-policy-fixture","private":true}');
  const userConfig = join(fixture, 'user.npmrc');
  const globalConfig = join(fixture, 'global.npmrc');

  const day = 86_400_000;
  const now = Date.now();
  const registry = createServer((req, res) => {
    if (req.url !== '/labs-npm-policy-probe') {
      res.writeHead(404).end();
      return;
    }
    const tarball = version => ({
      name: 'labs-npm-policy-probe',
      version,
      dist: { tarball: `${origin}/labs-npm-policy-probe/-/labs-npm-policy-probe-${version}.tgz` },
    });
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      name: 'labs-npm-policy-probe',
      'dist-tags': { latest: '1.1.0' },
      time: {
        '1.0.0': new Date(now - 8 * day),
        '1.0.1': new Date(now - 6 * day),
        '1.1.0': new Date(now - day),
      },
      versions: {
        '1.0.0': tarball('1.0.0'),
        '1.0.1': tarball('1.0.1'),
        '1.1.0': tarball('1.1.0'),
      },
    }));
  });
  await new Promise((resolve, reject) => {
    registry.once('error', reject);
    registry.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve, reject) => {
    registry.close(error => error ? reject(error) : resolve());
  }));
  const origin = `http://127.0.0.1:${registry.address().port}`;
  const install = spec => run(process.execPath, [
    npm, 'install', spec, '--package-lock-only', '--no-audit',
    '--registry', origin, '--cache', join(fixture, 'cache'),
    '--userconfig', userConfig, '--globalconfig', globalConfig,
  ], { cwd: fixture, timeout: 20_000 });

  await assert.rejects(install('labs-npm-policy-probe@1.1.0'), { stderr: /ETARGET/ });
  await install('labs-npm-policy-probe@^1.0.0');

  const lock = JSON.parse(await readFile(join(fixture, 'package-lock.json'), 'utf8'));
  assert.equal(lock.packages['node_modules/labs-npm-policy-probe'].version, '1.0.0');
});
