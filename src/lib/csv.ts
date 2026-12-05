/** Xuất CSV (UTF-8 có BOM để Excel mở đúng tiếng Việt). Chống CSV injection bằng cách thêm ' trước ô bắt đầu bằng = + - @. */
const escape = (v: unknown): string => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(escape).join(',')).join('\r\n');
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  downloadCsvText(filename, toCsv(headers, rows));
}

/** Tải nhiều bảng trong MỘT file CSV (cách nhau một dòng trống) để trình duyệt/iOS không chặn tải nhiều file liên tiếp. */
export function downloadCsvSections(filename: string, sections: Array<{ headers: string[]; rows: unknown[][] }>): void {
  downloadCsvText(filename, sections.map((s) => toCsv(s.headers, s.rows)).join('\r\n\r\n'));
}

function downloadCsvText(filename: string, text: string): void {
  const blob = new Blob(['﻿', text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
