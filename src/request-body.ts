/** Reads a field of a parsed body, which can be missing or not an object. */
export function readBodyField(body: unknown, name: string) {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[name]
    : undefined;
}
