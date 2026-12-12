import { VoucherChildrenPoint } from '../../shared/infra/database/schema/voucher.schema.js';
export const convertCSV = (data: VoucherChildrenPoint[]): Buffer => {
  const columns = [
    { key: 'voucherCode', header: 'Voucher_Code' },
    { key: 'quota', header: 'Quota' },
  ] as const;
  function escapeCell(value: unknown): string {
    let s = value == null ? '' : String(value);
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    if (/[",\r\n]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
    return s;
  }
  const headerLine = columns.map((c) => escapeCell(c.header)).join(',');
  const rowLines = data.map((row) =>
    columns.map((c) => escapeCell(row[c.key])).join(','),
  );
  const csv = '\uFEFF' + [headerLine, ...rowLines].join('\r\n');
  return Buffer.from(csv, 'utf8');
};
