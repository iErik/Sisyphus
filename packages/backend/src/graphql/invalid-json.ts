import { GraphQLError } from 'graphql';
import type { Plugin } from 'graphql-yoga';

const FIELDS = ['variables', 'extensions'];
const refusedRequests = new WeakSet<Request>();

/**
 * Refuses a request whose `variables` or `extensions` are text that isn't valid JSON. Yoga parses
 * them without expecting that, so it would look like a failure of the server.
 */
export const refuseInvalidJson: Plugin = {
  onRequestParse: ({ request, requestParser, setRequestParser }) => {
    if (!requestParser) return;
    if (request.method === 'GET') {
      setRequestParser((asked) => {
        checkFields(new URL(asked.url).searchParams, request);
        return requestParser(asked);
      });
    } else if (isSimpleForm(request)) {
      setRequestParser(async (asked) => {
        const form = await asked.text();
        checkFields(new URLSearchParams(form), request);
        // A body can only be read once, so Yoga gets a copy.
        return requestParser(new Request(asked.url, { method: 'POST', headers: asked.headers, body: form }));
      });
    }
  },
  onResponse: (answer) => {
    const { request, response } = answer;
    // Other errors that arrive as an event have the status 200 too. Only the answer tells whether this
    // one does, because Yoga has its own way of reading what the client accepts.
    const isEvent = response.headers.get('content-type')?.startsWith('text/event-stream');
    if (isEvent && refusedRequests.has(request)) {
      answer.setResponse(new Response(response.body, { status: 200, headers: response.headers }));
    }
  },
};

/** Recognizes a form the way Yoga does. */
function isSimpleForm({ headers }: Request): boolean {
  const type = headers.get('content-type')?.split(/[,;]/)[0]?.trim().toLowerCase();
  return type === 'application/x-www-form-urlencoded';
}

function checkFields(params: URLSearchParams, request: Request): void {
  for (const field of FIELDS) {
    try {
      // An empty text counts as missing.
      JSON.parse(params.get(field) || 'null');
    } catch {
      refusedRequests.add(request);
      // Leaves out the original error, because it can quote what the client sent.
      throw new GraphQLError(`The request's "${field}" isn't valid JSON.`, {
        extensions: { code: 'BAD_REQUEST', http: { status: 400 } },
      });
    }
  }
}
