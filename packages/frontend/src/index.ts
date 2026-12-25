import { prefixHint } from './prefix-hint.ts';

const hint = document.createElement('p');
hint.textContent = prefixHint('SIS');
document.body.append(hint);
