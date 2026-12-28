import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

// These stand for Docker and Skopeo, and a folder for the registry. The messages are GitHub's real ones.
const DOCKER = `#!/usr/bin/env bash
ref="\${!#}"; tag="\${ref##*:}"
case "$3" in
  inspect)
    if [ -e error ]; then cat error >&2; exit 1; fi
    if [ ! -e "tags/$tag" ]; then echo "ERROR: $ref: not found" >&2; exit 1; fi
    cat "tags/$tag" ;;
  create)
    tag="\${5##*:}"; shift 5
    if [ $# = 1 ]; then cp "tags/\${1##*:}" "tags/$tag"; else printf '%s\\n' "\${@#*@}" >"tags/$tag"; fi
    echo "$tag" >>created ;;
esac`;
const SKOPEO = `#!/usr/bin/env bash
case "$*" in
  *--no-creds*) [ ! -e private ] || { echo '403 Forbidden' >&2; exit 1; } ;;
  copy*) [ ! -e broken ] || exit 1 ;;
  inspect*amd64*) echo sha256:aaa ;;
  inspect*arm64*) echo sha256:bbb ;;
esac`;

let folder: string;
const write = (name: string, text = '') => { writeFileSync(join(folder, name), text, { mode: 0o755 }); };
const created = () => (existsSync(join(folder, 'created')) ? readFileSync(join(folder, 'created'), 'utf8').trim().split('\n') : []);
const publish = () => {
  const args = [join(import.meta.dirname, 'publish-image.sh'), 'registry.example/sisyphus', '0.2.0', '0.2', 'latest'];
  const PATH = `${join(folder, 'bin')}:${process.env['PATH'] ?? ''}`;
  const { status, stdout, stderr } = spawnSync('bash', args, { cwd: folder, env: { PATH }, encoding: 'utf8' });
  return { status, output: stdout + stderr };
};

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'sisyphus-publish-'));
  for (const name of ['bin', 'tags']) mkdirSync(join(folder, name));
  write('bin/docker', DOCKER);
  write('bin/skopeo', SKOPEO);
});
afterEach(() => { rmSync(folder, { recursive: true }); });

test('publishes a new version, and then the tags that move', () => {
  expect(publish().status).toBe(0);
  expect(created()).toEqual(['0.2.0', '0.2', 'latest']);
});

test('continues after a try that stopped halfway, without publishing the version again', () => {
  write('private');
  const { status, output } = publish();
  expect([status, created()]).toEqual([1, ['0.2.0']]);
  expect(output).toContain('make it public');
  rmSync(join(folder, 'private'));
  expect(publish().status).toBe(0);
  expect(created()).toEqual(['0.2.0', '0.2', 'latest']);
});

test('never replaces a published version with another image', () => {
  write('tags/0.2.0', 'sha256:aaa\nsha256:ccc\n');
  const { status, output } = publish();
  expect([status, created()]).toEqual([1, []]);
  expect(output).toContain('already published, with another image');
});

test.each([
  'ERROR: failed to do request: Head "https://registry.example/v2/sisyphus/manifests/0.2.0": connect: connection refused',
  'ERROR: failed to authorize: failed to fetch anonymous token: 403 Forbidden',
  'ERROR: unexpected status from HEAD request to https://registry.example/v2/sisyphus/manifests/0.2.0: 503 Service Unavailable',
  'ERROR: registry.example/other:0.2.0: not found',
  '',
])('publishes nothing if the registry answers "%s"', (message) => {
  write('error', message);
  const { status, output } = publish();
  expect([status, created()]).toEqual([1, []]);
  expect(output).toContain(message);
});

test('publishes nothing if an upload fails', () => {
  write('broken');
  expect([publish().status, created()]).toEqual([1, []]);
});
