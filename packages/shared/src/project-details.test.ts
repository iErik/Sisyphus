import { expect, test } from 'vitest';
import { projectDetails } from './project-details.ts';

const SISYPHUS = { name: 'Sisyphus', description: 'Push it up.', prefix: 'SIS' };

test('trims every field, and puts the prefix in capitals', () => {
  const details = { name: ' Sisyphus ', description: '\nPush it up.\n', prefix: ' sis ' };
  expect(projectDetails.parse(details)).toEqual(SISYPHUS);
});

test.each([undefined, null, ''])('accepts %j as the description', (description) => {
  expect(projectDetails.parse({ ...SISYPHUS, description }).description).toBe(description);
});

test.each([
  ['name', 'a', ' \t '],
  ['name', '🪨'.repeat(100), '🪨'.repeat(101)],
  ['name', 'Reading list', 'Reading\nlist'],
  ['description', '🪨'.repeat(1000), '🪨'.repeat(1001)],
  ['description', 'Books\r\n\tand articles', 'Books\0'],
  ['prefix', 'ss', 'ß'],
])('accepts the %s %j and refuses %j', (field, accepted, refused) => {
  expect(projectDetails.safeParse({ ...SISYPHUS, [field]: accepted }).success).toBe(true);
  const { error } = projectDetails.safeParse({ ...SISYPHUS, [field]: refused });
  expect([...new Set(error?.issues.map(({ path }) => path[0]))]).toEqual([field]);
});
