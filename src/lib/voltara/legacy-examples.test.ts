import { expect, it } from "vitest";
import { calibrate, forecastMonth } from "./calc";
import { defaultState, legacyExampleAppliances, legacyExampleReference } from "./defaults";
import { removeLegacyExamples } from "./legacy-examples";
import { loadState, parseBackup } from "./storage";

function legacy() {
  const state = defaultState();
  return { ...state, settings: { ...state.settings, region: "RJ", ...legacyExampleReference }, appliances: legacyExampleAppliances() };
}
const stored = (state: unknown) => ({ getItem: () => JSON.stringify(state), setItem: () => {} });

it("começa sem registros, tarifa ou previsão fictícios", () => {
  const state = loadState(null);
  expect(state).toMatchObject({ appliances: [], bills: [], waterBills: [], expenses: [], settings: { tariff: 0, referenceValue: 0, referenceMonth: "" } });
  expect(parseBackup(JSON.stringify(state))).toEqual(state);
  expect(forecastMonth(state, "2026-12")).toMatchObject({ cost: 0, items: [] });
});

it("abre o perfil antigo intocado sem os exemplos, mas não reescreve backups", () => {
  const state = legacy();
  expect(loadState(stored(state))).toEqual(defaultState());
  expect(parseBackup(JSON.stringify(state))).toEqual(state);
});

it("preserva perfil misto na abertura e retira só exemplos na limpeza solicitada", () => {
  const state = legacy();
  state.appliances[0] = { ...state.appliances[0]!, name: "Meu PC" };
  state.appliances.push({ ...state.appliances[1]!, id: "real-fan" });
  state.expenses.push({ id: "e1", amount: 60, note: "Mercado", date: "2026-12-04" });
  state.waterBills.push({ id: "w1", month: "2026-12", value: 80 });
  state.bills.push({ id: "b1", month: "2026-10", value: 220 });
  state.settings.tariff = 1.17;
  expect(loadState(stored(state))).toEqual(state);
  const cleaned = removeLegacyExamples(state);
  expect(cleaned.appliances.map(a => a.id)).toEqual(["pc", "real-fan"]);
  expect(cleaned.expenses).toEqual(state.expenses);
  expect(cleaned.bills).toEqual(state.bills);
  expect(cleaned.waterBills).toEqual(state.waterBills);
  expect(cleaned.settings.tariff).toBe(1.17);
  expect(cleaned.settings.referenceValue).toBe(0);
  expect(removeLegacyExamples(cleaned)).toBe(cleaned);
  expect(calibrate(cleaned).source).toBe("bill");
});

it("não inventa consumo a partir de uma fatura sem tarifa ou kWh", () => {
  const state = defaultState();
  state.bills = [{ id: "bill", month: "2026-11", value: 220 }];
  expect(calibrate(state)).toMatchObject({ billValue: 220, billKwh: 0, overshoot: false });
});
