import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compareVersions, formatVersion, newestVersion, nextVersion, parseVersion, type Step, type Version } from './versions.ts';

// The server reads its version from here too.
export const VERSION_FILE = 'packages/backend/package.json';
const USAGE = 'Usage: pnpm release <version, patch, minor or major> [--push]';

class Refusal extends Error {}

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** The versions that have a tag. */
export function releasedVersions(): Version[] {
  return git('tag', '--list', 'v*').split('\n').flatMap((tag) => parseVersion(tag.slice(1)) ?? []);
}

export function readVersion(): string {
  return (JSON.parse(readFileSync(VERSION_FILE, 'utf8')) as { version: string }).version;
}

function release(): void {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { push: { type: 'boolean' } } });
  const [wanted, ...others] = positionals;
  if (!wanted || others.length > 0) throw new Refusal(USAGE);
  const isStep = (text: string): text is Step => ['patch', 'minor', 'major'].includes(text);

  if (git('branch', '--show-current') !== 'master') throw new Refusal('Switch to master first.');
  if (git('status', '--porcelain')) throw new Refusal('Commit or remove your changes first.');
  git('fetch', '--quiet', '--tags', 'origin', '+refs/heads/master:refs/remotes/origin/master');
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/master')) {
    throw new Refusal('Your master is not the same as the one on GitHub. Pull or push first.');
  }

  const inCode = parseVersion(readVersion());
  if (!inCode) throw new Refusal(`The version in ${VERSION_FILE} isn't valid.`);
  const released = releasedVersions();
  const version = isStep(wanted) ? nextVersion(wanted, released, inCode) : parseVersion(wanted);
  if (!version) throw new Refusal(`"${wanted}" isn't a version, such as 0.2.0 or 0.2.0-rc.1.\n${USAGE}`);
  const text = formatVersion(version);
  // Not compared with the version in the code, which may never have been released.
  const newest = newestVersion(released);
  if (newest && compareVersions(version, newest) <= 0) {
    throw new Refusal(`${text} has to be higher than ${formatVersion(newest)}, which already has a tag.`);
  }

  const tag = `v${text}`;
  // The first release can have the version that's already in the code.
  if (text !== readVersion()) {
    const file = readFileSync(VERSION_FILE, 'utf8');
    writeFileSync(VERSION_FILE, file.replace(/"version": "[^"]*"/, `"version": "${text}"`));
    git('commit', '--quiet', '--message', `Release ${tag}`, '--', VERSION_FILE);
  }
  git('tag', '--annotate', '--message', `Sisyphus ${text}`, tag);
  const push = ['push', '--atomic', 'origin', 'master', tag];
  if (values.push) {
    git(...push);
    console.log(`Pushed ${tag}. GitHub now builds, tests and publishes it.`);
  } else {
    console.log(`Created ${tag}, only on this machine. To publish it, run:\n\n  git ${push.join(' ')}`);
  }
}

if (import.meta.main) {
  try {
    release();
  } catch (error) {
    const { stderr } = error as { stderr?: string };
    console.error(error instanceof Refusal ? error.message : (stderr ?? error));
    process.exitCode = 1;
  }
}
