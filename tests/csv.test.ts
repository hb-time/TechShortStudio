import { describe, expect, it } from "vitest";
import { chartCategoriesFromCsv, jsonLinesToTable, parseCsv } from "../src/compiler/csv";

describe("CSV import", () => {
  it("parses headers, rows and CRLF with a BOM", () => {
    const table = parseCsv("\uFEFFlabel,value\r\n安装,42\r\n渲染,65\r\n");
    expect(table.headers).toEqual(["label", "value"]);
    expect(table.rows).toEqual([
      { label: "安装", value: "42" },
      { label: "渲染", value: "65" },
    ]);
  });

  it("handles quoted fields with commas and escaped quotes", () => {
    const table = parseCsv('name,note\n"a,b","say ""hi"""\n');
    expect(table.rows[0]).toEqual({ name: "a,b", note: 'say "hi"' });
  });

  it("skips blank lines", () => {
    const table = parseCsv("a,b\n\n1,2\n\n");
    expect(table.rows).toHaveLength(1);
  });

  it("maps rows to chart categories with strict numbers", () => {
    const table = parseCsv("stage,seconds\n安装,42\n打包,18\n渲染,65\n");
    const result = chartCategoriesFromCsv(table, "stage", "seconds");
    expect(result.errors).toEqual([]);
    expect(result.categories).toEqual([
      { label: "安装", value: 42 },
      { label: "打包", value: 18 },
      { label: "渲染", value: 65 },
    ]);
  });

  it("reports non-numeric values and missing columns", () => {
    const table = parseCsv("stage,seconds\n安装,fast\n");
    expect(chartCategoriesFromCsv(table, "stage", "seconds").errors).toHaveLength(1);
    expect(chartCategoriesFromCsv(table, "stage", "nope").errors).toHaveLength(1);
  });

  it("supports a row limit", () => {
    const table = parseCsv("k,v\n1,1\n2,2\n3,3\n");
    expect(chartCategoriesFromCsv(table, "k", "v", 2).categories).toHaveLength(2);
  });

  it("parses JSON Lines into the same table shape", () => {
    const table = jsonLinesToTable(
      '{"stage":"安装","seconds":42}\n{"stage":"渲染","seconds":65,"note":"x"}\n',
    );
    expect(table.headers).toEqual(["stage", "seconds", "note"]);
    expect(table.rows).toEqual([
      { stage: "安装", seconds: "42", note: "" },
      { stage: "渲染", seconds: "65", note: "x" },
    ]);
    expect(chartCategoriesFromCsv(table, "stage", "seconds").categories).toEqual([
      { label: "安装", value: 42 },
      { label: "渲染", value: 65 },
    ]);
  });

  it("rejects invalid JSON Lines with the line number", () => {
    expect(() => jsonLinesToTable('{"a":1}\nnot json\n')).toThrow(/第 2 行/);
    expect(() => jsonLinesToTable("[1,2]\n")).toThrow(/JSON 对象/);
  });
});
