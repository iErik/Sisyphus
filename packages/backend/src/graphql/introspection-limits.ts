import {
  GraphQLError,
  isIntrospectionType,
  Kind,
  type ASTVisitor,
  type FieldNode,
  type SelectionSetNode,
  type ValidationContext,
} from 'graphql';

/** What a type gives in lists. Each can lead back to types, so nesting them multiplies the answer. */
const LISTS = ['fields', 'interfaces', 'possibleTypes', 'inputFields', 'enumValues'];

/**
 * Refuses introspection that asks for the same thing many times over, because a small query could
 * then give an answer of over 100 MB. The standard introspection query does neither.
 */
export function introspectionLimitsRule(context: ValidationContext): ASTVisitor {
  const listsInFragments = new Map<string, string | undefined>();
  let isRefused = false;

  // Names are enough here, because introspection never leads back to our own types.
  const findList = ({ selections }: SelectionSetNode): string | undefined => {
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD && LISTS.includes(selection.name.value)) return selection.name.value;
      const found =
        selection.kind === Kind.FRAGMENT_SPREAD
          ? findListInFragment(selection.name.value)
          : selection.selectionSet && findList(selection.selectionSet);
      if (found) return found;
    }
    return undefined;
  };
  const findListInFragment = (name: string): string | undefined => {
    if (listsInFragments.has(name)) return listsInFragments.get(name);
    // Stops at a fragment that uses itself, which another rule refuses.
    listsInFragments.set(name, undefined);
    const fragment = context.getFragment(name);
    const found = fragment ? findList(fragment.selectionSet) : undefined;
    listsInFragments.set(name, found);
    return found;
  };

  // Only once, because the answer would otherwise repeat it for every field.
  const refuse = (node: FieldNode, message: string) => {
    if (isRefused) return;
    isRefused = true;
    context.reportError(new GraphQLError(message, { nodes: node, extensions: { code: 'QUERY_TOO_LARGE' } }));
  };

  return {
    Field: (node) => {
      const name = node.name.value;
      const parent = context.getParentType();
      const isInside = parent ? isIntrospectionType(parent) : false;
      if (!isInside && name !== '__schema') return;
      if (node.alias && node.alias.value !== name) {
        refuse(node, "Introspection fields can't be renamed, except __type.");
      }
      const inner = LISTS.includes(name) && node.selectionSet && findList(node.selectionSet);
      if (inner) refuse(node, `Introspection can't ask for ${inner} inside ${name}.`);
    },
  };
}
