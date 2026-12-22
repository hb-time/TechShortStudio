export interface CsvTable {
  headers: string[];
  rows: Record<string, string>[];
}

/** RFC 4180-ish CSV parser: quoted fields, escaped quotes, CRLF, BOM. */
export function parseCsv(text: string): CsvTable {
  const input = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i] as string;
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const nonEmpty = rows.filter((entry) => entry.some((cell) => cell.trim() !== ""));
  const headers = (nonEmpty[0] ?? []).map((header) => header.trim());
  const dataRows = nonEmpty.slice(1).map((entry) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = (entry[index] ?? "").trim();
    });
    return record;
  });
  return { headers, rows: dataRows };
}

/** JSON Lines → table: one JSON object per line, keys become headers. */
export function jsonLinesToTable(text: string): CsvTable {
  const records: Record<string, unknown>[] = [];
  text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .forEach((line, index) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new Error(`第 ${index + 1} 行不是合法 JSON`);
      }
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`第 ${index + 1} 行必须是 JSON 对象`);
      }
      records.push(parsed as Record<string, unknown>);
    });
  const headers = [...new Set(records.flatMap((record) => Object.keys(record)))];
  const rows = records.map((record) => {
    const row: Record<string, string> = {};
    for (const header of headers) {
      const value = record[header];
      row[header] = value === undefined || value === null ? "" : String(value);
    }
    return row;
  });
  return { headers, rows };
}

export interface ChartCategory {
  label: string;
  value: number;
}

export interface CsvChartResult {
  categories: ChartCategory[];
  errors: string[];
}

/** Maps CSV rows to chart categories with strict numeric parsing. */
export function chartCategoriesFromCsv(
  table: CsvTable,
  labelColumn: string,
  valueColumn: string,
  limit?: number,
): CsvChartResult {
  const errors: string[] = [];
  if (!table.headers.includes(labelColumn)) errors.push(`缺少标签列 ${labelColumn}`);
  if (!table.headers.includes(valueColumn)) errors.push(`缺少数值列 ${valueColumn}`);
  const categories: ChartCategory[] = [];
  if (errors.length > 0) return { categories, errors };
  table.rows.forEach((row, index) => {
    const label = row[labelColumn] ?? "";
    const rawValue = row[valueColumn] ?? "";
    if (label === "" && rawValue === "") return;
    const value = Number(rawValue.replace(/_/g, ""));
    if (rawValue === "" || !Number.isFinite(value)) {
      errors.push(`第 ${index + 2} 行的数值 "${rawValue}" 不是数字`);
      return;
    }
    categories.push({ label, value });
  });
  return {
    categories: limit !== undefined ? categories.slice(0, limit) : categories,
    errors,
  };
}
