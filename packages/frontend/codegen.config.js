import { fileURLToPath, URL } from 'node:url';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

/** Generates the types of our GraphQL queries from the backend's committed schema. */
export default {
  schema: path('../backend/schema.graphql'),
  documents: [path('src/**/*.{ts,tsx}'), `!${path('src/graphql')}/**`],
  generates: {
    [path('src/graphql/')]: {
      preset: 'client',
      presetConfig: { fragmentMasking: false },
      config: {
        documentMode: 'string',
        useTypeImports: true,
        strictScalars: true,
        scalars: { DateTime: 'string' },
      },
    },
  },
};
