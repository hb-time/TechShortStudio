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
 * 0.1 → 0.2 and 0.2 → 0.3 are metadata-only: every newer field (annotation/
 * image/svg elements, captions, layout, SVG tracks) is optional with defaults,
 * so existing projects load without loss.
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
  if (from === "0.1" || from === "0.2") {
    return {
      raw: { ...record, schemaVersion: SCHEMA_VERSION },
      migrated: true,
      from,
      to: SCHEMA_VERSION,
      notes: [
        `${from} → ${SCHEMA_VERSION}（仅版本号；rotation、annotation/image/svg 元素、字幕样式、scenes[].layout 与 SVG 属性轨道均为可选字段）`,
      ],
    };
  }
  return { raw, migrated: false, from, to: SCHEMA_VERSION, notes: [] };
}
