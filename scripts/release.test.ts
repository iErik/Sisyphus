import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

let folder: string;
let work: string;
let count = 0;
const versionFile = () => join(work, 'packages/backend/package.json');

// Nothing else reaches the commands, so the settings, signing and hooks of whoever runs this don't
// matter. Git refuses every address that isn't a folder on this machine.
const env = (): NodeJS.ProcessEnv => ({
  PATH: process.env['PATH'], HOME: folder, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
  GIT_AUTHOR_NAME: 'Ada', GIT_AUTHOR_EMAIL: 'ada@example.com', GIT_COMMITTER_NAME: 'Ada', GIT_COMMITTER_EMAIL: 'ada@example.com',
});
const git = (...args: string[]) => execFileSync('git', args, { cwd: work, env: env(), encoding: 'utf8', stdio: 'pipe' }).trim();
const run = (script: string, args: string[], more = {}) => {
  const file = join(import.meta.dirname, script);
  const { status, stdout, stderr } = spawnSync(process.execPath, [file, ...args], { cwd: work, env: { ...env(), ...more }, encoding: 'utf8' });
  return { status, output: stdout + stderr };
};
const release = (...args: string[]) => run('release.ts', args);
const onGitHub = (ref: string) => git('ls-remote', 'origin', ref).split('\t')[0];
const commit = (message: string) => { git('commit', '--allow-empty', '--message', message); };
/** Someone else merges something. */
const merge = () => {
  commit('Theirs');
  git('push', 'origin', 'master');
  git('reset', '--keep', 'HEAD~1');
  git('update-ref', 'refs/remotes/origin/master', 'HEAD');
};

// Two repositories, one of which stands for GitHub. Every test gets a copy of both.
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'sisyphus-release-'));
  work = join(folder, 'start/work');
  mkdirSync(join(work, 'packages/backend'), { recursive: true });
  writeFileSync(versionFile(), '{\n  "name": "backend",\n  "version": "0.1.0"\n}\n');
  git('init', '--quiet', '--template=', '--bare', '--initial-branch=master', '../github');
  git('init', '--quiet', '--template=', '--initial-branch=master');
  git('remote', 'add', 'origin', '../github');
  git('add', '.');
  commit('Start');
  git('push', '--quiet', 'origin', 'master');
});
beforeEach(() => {
  count += 1;
  const copy = join(folder, count.toString());
  cpSync(join(folder, 'start'), copy, { recursive: true });
  work = join(copy, 'work');
});
afterAll(() => { rmSync(folder, { recursive: true }); });

test('creates a commit and a tag, and pushes nothing', () => {
  const { status, output } = release('0.2.0');
  expect([status, git('log', '-1', '--format=%s'), git('cat-file', '-t', 'v0.2.0')]).toEqual([0, 'Release v0.2.0', 'tag']);
  expect(readFileSync(versionFile(), 'utf8')).toBe('{\n  "name": "backend",\n  "version": "0.2.0"\n}\n');
  expect(output).toContain('git push --atomic origin master v0.2.0');
  expect([onGitHub('v0.2.0'), git('status', '--porcelain')]).toEqual(['', '']);
});

test('pushes both when asked', () => {
  expect(release('0.2.0-rc.1', '--push').status).toBe(0);
  expect(onGitHub('v0.2.0-rc.1')).toBe(git('rev-parse', 'v0.2.0-rc.1'));
  expect(onGitHub('refs/heads/master')).toBe(git('rev-parse', 'HEAD'));
});

// The code already has the version 0.1.0, which was never released.
test('the first releases can lead up to the version in the code', () => {
  for (const version of ['0.1.0-rc.1', '0.1.0-rc.2', '0.1.0', 'patch']) {
    expect(release(version, '--push')).toMatchObject({ status: 0 });
  }
  expect(git('tag').split('\n')).toEqual(['v0.1.0', 'v0.1.0-rc.1', 'v0.1.0-rc.2', 'v0.1.1']);
});

test('the first release can have the version in the code, without a commit', () => {
  expect(release('minor').status).toBe(0);
  expect([git('log', '-1', '--format=%s'), git('describe')]).toEqual(['Start', 'v0.1.0']);
});

test.each<[string, () => unknown, string[], string]>([
  ['an invalid version', () => undefined, ['0.2'], "isn't a version"],
  ['no version', () => undefined, [], 'Usage'],
  ['an unknown option', () => undefined, ['patch', '--dry-run'], "Unknown option '--dry-run'"],
  ['another branch', () => git('switch', '--create', 'other'), ['patch'], 'Switch to master'],
  ['a changed file', () => { writeFileSync(versionFile(), '{"version":"0.1.0"}'); }, ['patch'], 'Commit or remove'],
  ['a new file', () => { writeFileSync(join(work, 'new'), ''); }, ['patch'], 'Commit or remove'],
  ['commits that GitHub lacks', () => { commit('Mine'); }, ['patch'], 'not the same'],
  ['commits that are only on GitHub', merge, ['patch'], 'not the same'],
  ['a version with a tag', () => git('tag', 'v0.2.0'), ['0.2.0'], 'higher than 0.2.0'],
  ['a version whose tag is only on GitHub', () => { git('push', 'origin', 'HEAD:refs/tags/v0.2.0'); }, ['0.2.0'], 'higher than 0.2.0'],
  ['a version below a released one', () => git('tag', 'v0.3.0'), ['0.2.0'], 'higher than 0.3.0'],
])('refuses %s, and changes nothing', (_, prepare, args, message) => {
  prepare();
  const state = () => [git('rev-parse', 'HEAD'), git('status', '--porcelain'), onGitHub('refs/heads/master'), onGitHub('v0.1.1')];
  const before = state();
  const { status, output } = release(...args, '--push');
  expect(output).toContain(message);
  expect(output).not.toContain('    at ');
  expect([status, state()]).toEqual([1, before]);
});

test('starting again works, as the README describes, when someone merged before the push', () => {
  release('0.2.0');
  const mine = git('rev-parse', 'HEAD');
  git('reset', '--keep', 'HEAD~1');
  merge();
  git('reset', '--keep', mine);
  expect(() => git('push', '--atomic', 'origin', 'master', 'v0.2.0')).toThrow('atomic push failed');
  expect(onGitHub('v0.2.0')).toBe('');

  git('tag', '--delete', 'v0.2.0');
  git('reset', '--keep', 'origin/master');
  git('pull', 'origin', 'master');
  expect(release('0.2.0', '--push').status).toBe(0);
  expect(git('log', '-3', '--format=%s')).toBe('Release v0.2.0\nTheirs\nStart');
});

test('lets GitHub publish only a tag that fits the code and is on master', () => {
  const check = (tag: string) => run('check-release.ts', [], { GITHUB_REF_NAME: tag });
  release('0.2.0', '--push');
  expect(check('v0.2.0')).toEqual({ status: 0, output: 'tags=0.2.0 0.2 latest\nlatest=true\npre-release=false\n' });
  expect(check('v0.3.0').output).toContain('the code has version 0.2.0');
  expect(check('v0.2.0;ls').output).toContain("isn't a version");
  expect(check('0.2.0').status).toBe(1);
  commit('Not on master');
  expect(check('v0.2.0').output).toContain("isn't on master");
});
