/** 委任書公開清單只包含尚待領取或尚待頒發的委任書。 */
export type WarrantStatus = 'collection' | 'presentation';

export interface PublicWarrant {
  name: string;
  position: string;
  troop: string;
  expiryDate: string;
  status: WarrantStatus;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

/** Defence in depth: the browser accepts only the same fields exposed by the proxy. */
export function sanitizePublicWarrants(value: unknown): PublicWarrant[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const row = record(entry);
    const status = row.status;
    if (status !== 'collection' && status !== 'presentation') return [];
    const name = text(row.name);
    const position = text(row.position);
    if (!name || !position) return [];
    return [{
      name,
      position,
      troop: text(row.troop),
      expiryDate: text(row.expiryDate),
      status,
    }];
  });
}

/** Ignore whitespace and Unicode presentation differences, but keep name matching exact. */
export function normalizeWarrantSearch(value: string): string {
  return value.normalize('NFC').replace(/[\s\u3000]+/g, '').trim();
}

export function findWarrants(
  warrants: PublicWarrant[],
  name: string,
  troop = '',
): PublicWarrant[] {
  const normalizedName = normalizeWarrantSearch(name);
  const normalizedTroop = normalizeWarrantSearch(troop);
  if (!normalizedName) return [];
  return warrants.filter((warrant) =>
    normalizeWarrantSearch(warrant.name) === normalizedName &&
    (!normalizedTroop || normalizeWarrantSearch(warrant.troop).includes(normalizedTroop)),
  );
}

export function warrantStatusLabel(status: WarrantStatus): string {
  return status === 'collection' ? '待領取' : '待頒發';
}
