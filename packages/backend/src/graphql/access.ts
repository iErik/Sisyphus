import {
  getOperationAST,
  isIntrospectionType,
  separateOperations,
  TypeInfo,
  visit,
  visitWithTypeInfo,
  type DocumentNode,
  type GraphQLSchema,
} from 'graphql';

/**
 * Who may ask for a field. Pass one of these as the field's `extensions`. A test makes sure that every
 * top-level field has one. A field without one needs an account, at any depth.
 *
 * Rules about roles belong in the feature code instead, where REST and MCP use them too.
 */
export const FOR_ANYONE = { access: 'anyone' };
export const FOR_ACCOUNTS = { access: 'accounts' };

/** Whether a request asks for anything that isn't for anyone, at any depth. */
export function needsAccount(
  schema: GraphQLSchema,
  document: DocumentNode,
  operationName?: string | null,
): boolean {
  const operation = getOperationAST(document, operationName);
  // Only what will run: the operation, with the fragments that it uses.
  const used = operation && separateOperations(document)[operation.name?.value ?? ''];
  if (!used) return true;
  const types = new TypeInfo(schema);
  let found = false;
  const visitor = visitWithTypeInfo(types, {
    Field: ({ name }) => {
      const parent = types.getParentType();
      // GraphQL's own fields, which describe the schema.
      if (name.value.startsWith('__') || (parent && isIntrospectionType(parent))) return;
      if (types.getFieldDef()?.extensions['access'] !== FOR_ANYONE.access) found = true;
    },
  });
  visit(used, visitor);
  return found;
}
