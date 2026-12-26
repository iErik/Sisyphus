// @vitest-environment node
import { Linter } from 'eslint';
import { expect, test } from 'vitest';
import { rawColors } from './raw-colors.js';

const linter = new Linter();
const config = {
  languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  rules: { 'no-restricted-syntax': ['error', ...rawColors] },
};
const problems = (code) => linter.verify(code, config).length;

test.each([
  '<p className="bg-[#123456]" />',
  '<p className="p-2 text-[red]" />',
  '<p className="hover:border-t-[#fff]/50" />',
  '<p className="[color:red]" />',
  '<p className="bg-[rgb(1_2_3)]" />',
  '<p className="bg-[linear-gradient(red,blue)]" />',
  '<p className="shadow-[0_0_2px_rgb(0_0_0)]" />',
  '<p className="shadow-[0_#fff_inset]" />',
  '<p className={`bg-[#123456] ${size}`} />',
  "<p style={{ color: 'red' }} />",
  "<p style={{ boxShadow: '0 0 2px #000' }} />",
  "<p style={{ background: `rgb(${r} 0 0)` }} />",
  "<p style={{ background: 'url(/hill.svg) Red' }} />",
  '<p className="bg-[linear-gradient(var(--color-page),red)]" />',
  '<svg fill="red" />',
  "<svg fill={'red'} stroke={`red`} />",
  "<p style={{ borderTop: '1px solid red' }} />",
  "<p style={{ 'color': on ? `red` : 'inherit' }} />",
  '<p className="[border:1px_solid_red]" />',
  '<p className="[background-image:linear-gradient(red,blue)]" />',
  '<p className="[box-shadow:0_0_2px_red]" />',
  '<p className="[--glow:red]" />',
  '<p className="bg-linear-[25deg,red_5%,blue]" />',
  '<p className="scrollbar-thumb-[red]" />',
  "<p style={{ textDecoration: 'underline red' }} />",
  "<p style={{ columnRule: '1px solid red' }} />",
  "<p style={{ WebkitFilter: 'drop-shadow(0 0 2px red)' }} />",
  "<p style={{ '--glow': 'red' }} />",
  '<svg fill="url(#fade) red" stroke="url( #fade ) #fff" />',
  "const accent = 'oklch(0.7 0.1 200)';",
])('rejects %s', (code) => {
  expect(problems(code)).toBeGreaterThan(0);
});

test.each([
  '<p className="bg-page text-muted border-action/50 text-[13px] bg-[url(/hill.svg)]" />',
  '<p className="grid-cols-[auto_1fr] bg-[var(--glow)] bg-(--glow) border-[3px]" />',
  "<p style={{ color: 'var(--color-muted)', width: '10px' }} />",
  '<svg fill="none" stroke="currentColor" />',
  "<p style={{ border: '1px solid var(--color-muted)', borderRadius: '4px' }} />",
  '<p className="text-[clamp(1rem,2vw,2rem)] bg-[url(/red.svg)]" />',
  '<p className="bg-[linear-gradient(to_right,var(--color-page),var(--color-primary))]" />',
  "<p style={{ background: 'url(/hill.svg)' }} />",
  "<p style={{ background: 'linear-gradient(var(--color-page), transparent)' }} />",
  '<svg fill="url(#gradient)" stroke="url(#fade)" />',
  '<svg fill="url( #abc )" stroke="url(/gradients.svg#abc)" />',
  '<p className="bg-[url(/icon_red_large.svg)] [mask:url(/a.svg#abc)]" />',
  '<svg><use href="/icons.svg#add" /></svg>',
  '<p className="animate-[snow_2s_linear] [animation:snow_2s] [font-family:Linen]" />',
  "<p style={{ animationName: 'snow', '--size': '10px' }} />",
  '<p className="mask-[linear-gradient(black,transparent)]" />',
  "<p style={{ maskImage: 'linear-gradient(black, transparent)' }} />",
  '<a href="#add-issue">SIS-12, the color (red)</a>',
])('allows %s', (code) => {
  expect(problems(code)).toBe(0);
});
