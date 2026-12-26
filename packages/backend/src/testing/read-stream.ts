/** Reads a response with live updates in the background. */
export function readStream(response: Response) {
  if (!response.body) throw new Error('The response has no body');
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let received = '';
  const readAll = async () => {
    for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
      received += piece.value;
    }
  };
  return {
    /** Everything that arrived so far. */
    text: () => received,
    ended: readAll(),
    /** Stops reading, like a client that goes away. */
    leave: () => reader.cancel(),
  };
}
