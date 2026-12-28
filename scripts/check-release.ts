// Runs on GitHub. Refuses a tag that must not be released, and says how to publish the others. That depends
// on what else has a tag by now, so every job that publishes something asks again.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { readVersion, releasedVersions } from './release.ts';
import { imageTags, parseVersion } from './versions.ts';

const tag = process.env['GITHUB_REF_NAME'] ?? '';
const version = tag.startsWith('v') ? parseVersion(tag.slice(1)) : undefined;
const isOnMaster = () => spawnSync('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/master']).status === 0;

if (!version) stop("The tag isn't a version, such as v0.2.0.");
else if (readVersion() !== tag.slice(1)) stop(`The tag is ${tag}, but the code has version ${readVersion()}.`);
else if (!isOnMaster()) stop("The tag's commit isn't on master.");
else {
  const tags = imageTags(version, releasedVersions());
  const outputs = { tags: tags.join(' '), latest: tags.includes('latest'), 'pre-release': version.preRelease.length > 0 };
  const lines = Object.entries(outputs).map(([name, value]) => `${name}=${value.toString()}\n`).join('');
  process.stdout.write(lines);
  if (process.env['GITHUB_OUTPUT']) appendFileSync(process.env['GITHUB_OUTPUT'], lines);
}

function stop(message: string): void {
  console.error(message);
  process.exitCode = 1;
}
