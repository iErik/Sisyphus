import { expect, test } from 'vitest';
import { compareVersions, formatVersion, imageTags, nextVersion, parseVersion, type Version } from './versions.ts';

const version = (text: string): Version => {
  const parsed = parseVersion(text);
  if (!parsed) throw new Error(`${text} isn't a version`);
  return parsed;
};

test.each(['', '1', '1.2', 'v1.2.3', '01.2.3', '1.2.3-', '1.2.3-01', '1.2.3-a..b', '1.2.3+build', '1.2.3 ', '1.2.3\n', '1.2.3;ls'])(
  'refuses %j as a version',
  (text) => {
    expect(parseVersion(text)).toBeUndefined();
  },
);

test('puts versions in order', () => {
  const inOrder = ['0.1.0-1', '0.1.0-alpha', '0.1.0-alpha.1', '0.1.0-alpha.beta', '0.1.0-beta.2', '0.1.0-beta.11', '0.1.0', '0.1.2', '0.1.10', '0.2.0', '1.0.0'];
  expect(inOrder.map(version).reverse().sort(compareVersions).map(formatVersion)).toEqual(inOrder);
});

// The code already has the version 0.1.0, which was never released.
test.each([
  [[], '0.1.0', '0.1.0', '1.0.0'],
  [['0.1.0-rc.1'], '0.1.0', '0.1.0', '1.0.0'],
  [['0.1.0-rc.1', '0.1.0-rc.2'], '0.1.0', '0.1.0', '1.0.0'],
  [['0.1.0', '0.1.0-rc.1', '0.1.0-rc.2'], '0.1.1', '0.2.0', '1.0.0'],
  [['0.1.10', '0.1.9'], '0.1.11', '0.2.0', '1.0.0'],
  [['0.2.1-rc.1'], '0.2.1', '0.3.0', '1.0.0'],
  [['1.0.0-rc.1'], '1.0.0', '1.0.0', '1.0.0'],
])('after %j, the next patch is %s, minor %s and major %s', (released, ...expected) => {
  const steps = ['patch', 'minor', 'major'] as const;
  const results = steps.map((step) => nextVersion(step, released.map(version), version('0.1.0')));
  expect(results.map(formatVersion)).toEqual(expected);
});

test.each([
  ['0.2.3', [], '0.2.3 0.2 latest'],
  ['1.2.3', ['0.9.0', '1.2.2'], '1.2.3 1.2 1 latest'],
  ['0.2.3-rc.1', [], '0.2.3-rc.1'],
  ['0.2.3', ['0.2.3', '0.3.0-rc.1'], '0.2.3 0.2 latest'],
  ['0.2.3', ['0.2.4'], '0.2.3'],
  ['0.2.4', ['0.3.0'], '0.2.4 0.2'],
  ['1.2.4', ['1.3.0', '2.0.0'], '1.2.4 1.2'],
])('%s, with %j released, gets the tags %s', (text, released, tags) => {
  expect(imageTags(version(text), released.map(version)).join(' ')).toBe(tags);
});
