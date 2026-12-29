import { GraphQLError } from 'graphql';
import type { Plugin } from 'graphql-yoga';

const FIELDS = ['variables', 'extensions'];

/**
 * Refuses a request whose `variables` or `extensions` are text that isn't valid JSON. Yoga parses
 * them without expecting that, so it would look like a failure of the server.
 */
export const refuseInvalidJson: Plugin = {
  onRequestParse: ({ request, requestParser, setRequestParser }) => {
    if (!requestParser) return;
    if (request.method === 'GET') {
      setRequestParser((asked) => {
        checkFields(new URL(asked.url).searchParams, asked);
        return requestParser(asked);
      });
    } else if (isSimpleForm(request)) {
      setRequestParser(async (asked) => {
        const form = await asked.text();
        checkFields(new URLSearchParams(form), asked);
        // A body can only be read once, so Yoga gets a copy.
        return requestParser(new Request(asked.url, { method: 'POST', headers: asked.headers, body: form }));
      });
    }
  },
};

/** Recognizes a form the way Yoga does. */
function isSimpleForm({ headers }: Request): boolean {
  const type = headers.get('content-type')?.split(/[,;]/)[0]?.trim().toLowerCase();
  return type === 'application/x-www-form-urlencoded';
}

function checkFields(params: URLSearchParams, { headers }: Request): void {
  // Yoga then keeps the status 200, as for other errors that arrive as an event.
  const wantsEvents = headers.get('accept')?.includes('text/event-stream') ?? false;
  for (const field of FIELDS) {
    try {
      // An empty text counts as missing.
      JSON.parse(params.get(field) || 'null');
    } catch {
      // Leaves out the original error, because it can quote what the client sent.
      throw new GraphQLError(`The request's "${field}" isn't valid JSON.`, {
        extensions: { code: 'BAD_REQUEST', http: { status: 400, spec: wantsEvents } },
      });
    }
  }
}
