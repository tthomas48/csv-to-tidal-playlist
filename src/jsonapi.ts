import type { JsonApiDocument, JsonApiResource } from './types.js';

export function asArray<T>(data: T | T[] | undefined): T[] {
  if (data == null) return [];
  return Array.isArray(data) ? data : [data];
}

export function findIncluded(
  included: JsonApiResource[] | undefined,
  type: string,
  id: string,
): JsonApiResource | undefined {
  return included?.find((r) => r.type === type && r.id === id);
}

/** From a relationship-only document (data is identifiers), hydrate from `included`. */
export function hydrateIdentifiers(
  doc: JsonApiDocument,
  included: JsonApiResource[] | undefined,
): JsonApiResource[] {
  const rows = asArray(doc.data);
  const inc = included ?? doc.included ?? [];
  return rows.map((row) => {
    const id = (row as { id: string }).id;
    const type = (row as { type: string }).type;
    // Prefer `included` copy when present; otherwise keep primary `data` (it may carry
    // `attributes` even when not duplicated in `included`). Do not fall back to `{ id, type }`
    // only — that drops inline attributes (e.g. GET /playlists collection).
    return findIncluded(inc, type, id) ?? (row as JsonApiResource);
  });
}
