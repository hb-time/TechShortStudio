import { SCHEMA_VERSION } from "./common";

export interface MigrationResult {
  /** Migrated raw value (safe to pass to VideoSpecSchema). */
  raw: unknown;
  /** True when schemaVersion was upgraded. */
  migrated: boolean;
  from: string | null;
  to: string;
  notes: string[];
}

/**
 * Pure, in-memory upgrade of older specs to the current schema version.
 * Unknown versions are returned untouched so the schema reports the error.
 *
 * 0.1 → 0.2 is metadata-only: every v0.2 field (annotation/image elements,
 * captions.maxLines/style, scenes[].layout) is optional with defaults.
 */
export function migrateSpec(raw: unknown): MigrationResult {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { raw, migrated: false, from: null, to: SCHEMA_VERSION, notes: [] };
  }
  const record = raw as Record<string, unknown>;
  const from = typeof record.schemaVersion === "string" ? record.schemaVersion : null;
  if (from === SCHEMA_VERSION) {
    return { raw, migrated: false, from, to: SCHEMA_VERSION, notes: [] };
  }
  if (from === "0.1") {
    return {
      raw: { ...record, schemaVersion: SCHEMA_VERSION },
      migrated: true,
      from,
      to: SCHEMA_VERSION,
      notes: [
        "schemaVersion 0.1 → 0.2（仅版本号；captions.maxLines/style、scenes[].layout、annotation/image 元素均为可选）",
      ],
    };
  }
  return { raw, migrated: false, from, to: SCHEMA_VERSION, notes: [] };
}
