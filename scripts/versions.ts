export interface Version {
  numbers: [number, number, number];
  /** What follows a `-`, such as `rc.1`. Empty for a stable version. */
  preRelease: string[];
}

export type Step = 'patch' | 'minor' | 'major';

const NUMBER = '(0|[1-9]\\d*)';
const PART = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][\\dA-Za-z-]*)';
// Semantic Versioning, without build metadata: an image tag can't contain a `+`.
const PATTERN = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}(?:-(${PART}(?:\\.${PART})*))?$`);

export function parseVersion(text: string): Version | undefined {
  const match = PATTERN.exec(text);
  if (!match) return undefined;
  const [major, minor, patch] = match.slice(1, 4).map(Number) as [number, number, number];
  return { numbers: [major, minor, patch], preRelease: match[4]?.split('.') ?? [] };
}

export function formatVersion({ numbers, preRelease }: Version): string {
  return numbers.join('.') + (preRelease.length > 0 ? `-${preRelease.join('.')}` : '');
}

/** Below 0 if `a` comes before `b`. */
export function compareVersions(a: Version, b: Version): number {
  for (const [index, number] of a.numbers.entries()) {
    if (number !== b.numbers[index]) return number - (b.numbers[index] ?? 0);
  }
  if (a.preRelease.length === 0 || b.preRelease.length === 0) return b.preRelease.length - a.preRelease.length;
  for (const [index, part] of a.preRelease.entries()) {
    const other = b.preRelease[index];
    if (other === undefined) return 1;
    if (part === other) continue;
    const [isNumber, isOtherNumber] = [/^\d+$/.test(part), /^\d+$/.test(other)];
    if (isNumber && isOtherNumber) return Number(part) - Number(other);
    // Numbers come before words.
    if (isNumber !== isOtherNumber) return isNumber ? -1 : 1;
    return part < other ? -1 : 1;
  }
  return a.preRelease.length - b.preRelease.length;
}

export function newestVersion(versions: Version[]): Version | undefined {
  return versions.toSorted(compareVersions).at(-1);
}

/**
 * The next stable version after the released ones. One that only had a pre-release is still to come, and so
 * is the version in the code before the first release.
 */
export function nextVersion(step: Step, released: Version[], inCode: Version): Version {
  const { numbers: [major, minor, patch], preRelease } = newestVersion(released) ?? inCode;
  const isToCome = released.length === 0 || preRelease.length > 0;
  const next = (...numbers: Version['numbers']) => ({ numbers, preRelease: [] });
  if (step === 'major') return isToCome && minor === 0 && patch === 0 ? next(major, 0, 0) : next(major + 1, 0, 0);
  if (step === 'minor') return isToCome && patch === 0 ? next(major, minor, 0) : next(major, minor + 1, 0);
  return isToCome ? next(major, minor, patch) : next(major, minor, patch + 1);
}

/**
 * The tags that an image gets. Those that move, such as `latest`, go only to the newest stable version
 * they stand for, so running an old release again never moves them back.
 */
export function imageTags(version: Version, released: Version[]): string[] {
  const exact = formatVersion(version);
  if (version.preRelease.length > 0) return [exact];
  const [major, minor] = version.numbers;
  const newer = released.filter((other) => other.preRelease.length === 0 && compareVersions(other, version) > 0);
  const isNewestOf = (...start: number[]) => !newer.some(({ numbers }) => start.every((number, index) => number === numbers[index]));
  return [
    exact,
    ...(isNewestOf(major, minor) ? [`${major.toString()}.${minor.toString()}`] : []),
    ...(major > 0 && isNewestOf(major) ? [major.toString()] : []),
    ...(isNewestOf() ? ['latest'] : []),
  ];
}
