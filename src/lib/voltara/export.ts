import { billError, projection } from "./calc";
import type { MonthKey, VoltaraState } from "./types";
import { roomName } from "./rooms";

const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
// Only free-text notes need formula protection; negative numeric CSV fields stay numeric.
const safeNote = (text: string) => /^[\s\uFEFF]*[=+\-@\t\r\n]/.test(text) ? "'" + text : text;
const n = (v: number) => v.toFixed(2).replace(".", ",");

export function projectionCsv(state: VoltaraState, from: MonthKey): string {
  const rows = [["mes", "dias", "kwh_min", "kwh_central", "kwh_max", "rs_min", "rs_central", "rs_max"].map(esc).join(";")];
  for (const f of projection(state, from, 13)) {
    const known = f.kwh > 0;
    const priced = state.settings.tariff > 0 && (known || state.settings.fixedCharges > 0);
    rows.push([f.month, f.days,
      ...(known ? [n(f.kwhMin), n(f.kwh), n(f.kwhMax)] : ["", "", ""]),
      ...(priced ? [n(f.costMin), n(f.cost), n(f.costMax)] : ["", "", ""]),
    ].map(esc).join(";"));
  }
  return rows.join("\n");
}
export function historyCsv(state: VoltaraState): string {
  const rows = [["competencia", "valor_rs", "kwh", "previsto_rs", "erro_rs"].map(esc).join(";")];
  for (const b of [...state.bills].sort((a, b) => a.month.localeCompare(b.month))) {
    const e = billError(state, b);
    const priced = state.settings.tariff > 0 && e.predicted > 0;
    rows.push([b.month, n(b.value), b.kwh ? n(b.kwh) : "", priced ? n(e.predicted) : "", priced ? n(e.error) : ""].map(esc).join(";"));
  }
  return rows.join("\n");
}
/** Contas de água em CSV; jamais misturadas aos kWh de eletricidade. */
export function waterHistoryCsv(state: VoltaraState): string {
  const rows = [["mes", "valor_rs", "consumo_m3", "anotacao"].map(esc).join(";")];
  for (const b of [...state.waterBills].sort((a, b) => a.month.localeCompare(b.month))) {
    rows.push([b.month, n(b.value), b.m3 === undefined ? "" : n(b.m3), safeNote(b.note ?? "")].map(esc).join(";"));
  }
  return "\uFEFF" + rows.join("\n");
}
export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


/** CSV de despesas individuais, independente do histórico de faturas de energia. */
export function expensesCsv(state: VoltaraState, month?: MonthKey): string {
  const rows = [["data", "anotacao", "valor_rs", "comodo"].map(esc).join(";")];
  const expenses = state.expenses.filter((e) => !month || e.date.startsWith(month + "-"))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const expense of expenses) {
    rows.push([expense.date, safeNote(expense.note), n(expense.amount), expense.room ? roomName(expense.room) : ""].map(esc).join(";"));
  }
  return "\uFEFF" + rows.join("\n");
}
