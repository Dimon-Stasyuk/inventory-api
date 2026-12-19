/** Reads a field of a parsed JSON body, which can be missing or not an object. */
export function bodyField(body: unknown, name: string): unknown {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)[name]
    : undefined;
}
