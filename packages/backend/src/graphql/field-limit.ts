import {
  GraphQLError,
  Kind,
  type ASTVisitor,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';
import { QUERY_LIMITS } from './builder.ts';

/**
 * Refuses queries with more fields than the cost limit allows. The cost is only checked once one of
 * our own fields runs, so this covers queries made of GraphQL's fields, such as `__schema`.
 */
export function fieldLimitRule(context: ValidationContext): ASTVisitor {
  const fragmentCounts = new Map<string, number>();

  // Counts a fragment's fields every time it's used, because each use runs them again.
  const countFields = ({ selections }: SelectionSetNode): number => {
    let count = 0;
    for (const selection of selections) {
      if (selection.kind === Kind.FRAGMENT_SPREAD) count += countFragment(selection.name.value);
      else {
        if (selection.kind === Kind.FIELD) count += 1;
        if (selection.selectionSet) count += countFields(selection.selectionSet);
      }
    }
    return count;
  };
  const countFragment = (name: string): number => {
    const known = fragmentCounts.get(name);
    if (known !== undefined) return known;
    // Stops at a fragment that uses itself, which another rule refuses.
    fragmentCounts.set(name, 0);
    const fragment = context.getFragment(name);
    const count = fragment ? countFields(fragment.selectionSet) : 0;
    fragmentCounts.set(name, count);
    return count;
  };

  return {
    OperationDefinition: (operation) => {
      const count = countFields(operation.selectionSet);
      if (count <= QUERY_LIMITS.complexity) return;
      context.reportError(
        new GraphQLError(
          `The query has ${count.toString()} fields. The limit is ${QUERY_LIMITS.complexity.toString()}.`,
          { nodes: operation, extensions: { code: 'QUERY_TOO_LARGE' } },
        ),
      );
    },
  };
}
