import { defineProject } from 'vitest/config';

export default defineProject({
  // Find packages the way Node does. By default, Vite picks another build of some, and tests then
  // load a package such as graphql twice.
  ssr: { resolve: { conditions: ['module-sync', 'node'] } },
});
