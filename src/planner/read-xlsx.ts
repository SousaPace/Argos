import ExcelJS from "exceljs";
import JSZip from "jszip";

/**
 * Rows of the first sheet of an .xlsx, as plain values (formula cells give their result).
 * Some ERP exports name the sheet part "xl/worksheets/Sheet1.xml" (capital S), which exceljs does
 * not recognise: part names are lower-cased first, in memory only.
 */
export async function readFirstSheet(data: ArrayBuffer): Promise<unknown[][]> {
  const zip = await JSZip.loadAsync(data);
  const renames = Object.keys(zip.files).filter((n) => /^xl\/worksheets\/Sheet\d+\.xml$/.test(n));
  if (renames.length) {
    for (const name of renames) {
      const content = await zip.file(name)!.async("uint8array");
      zip.remove(name);
      zip.file(name.replace("/Sheet", "/sheet"), content);
    }
    for (const part of ["xl/_rels/workbook.xml.rels", "[Content_Types].xml"]) {
      const file = zip.file(part);
      if (file)
        zip.file(
          part,
          (await file.async("string")).replace(
            /worksheets\/Sheet(\d+)\.xml/g,
            "worksheets/sheet$1.xml",
          ),
        );
    }
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await zip.generateAsync({ type: "arraybuffer" })) as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("El Excel no tiene hojas.");
  const rows: unknown[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = (row.values as unknown[]).slice(1);
    rows.push(values.map((v) => (v && typeof v === "object" && "result" in v ? v.result : v)));
  });
  return rows;
}
