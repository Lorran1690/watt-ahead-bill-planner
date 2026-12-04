import { describe, expect, it } from "vitest";
import { defaultState } from "./defaults";
import { historyCsv, projectionCsv } from "./export";
import { removeExpenseAndUnlink, shoppingExpenseId } from "./shopping-expense";
import { adjustSimulatedUsage } from "./simulation";
import { readStoredState, saveState } from "./storage";
import type { PowerAppliance } from "./types";

describe("integridade dos dados locais", () => {
  it("distingue armazenamento ilegível de perfil novo e propaga falha de gravação", () => {
    expect(() => readStoredState({ getItem: () => "{corrompido", setItem: () => {} })).toThrow();
    expect(readStoredState({ getItem: () => null, setItem: () => {} })).toEqual(defaultState());
    expect(() => saveState({
      getItem: () => null,
      setItem: () => { throw new DOMException("sem espaço", "QuotaExceededError"); },
    }, defaultState())).toThrow();
  });

  it("remove gasto vinculado e categoria em uma transformação sem tocar em outros registros", () => {
    const state = defaultState(), id = shoppingExpenseId("compra");
    state.expenses = [
      { id, date: "2026-12-04", note: "Pão", amount: 5 },
      { id: "outro", date: "2026-12-04", note: "Outro", amount: 7 },
    ];
    state.finance = [
      { type: "shopping", id: "compra", title: "Pão", quantity: 1, unitCents: 500, purchased: true, checked: true },
      { type: "expense-category", id: "cat-1", expenseId: id, category: "Alimentação" },
      { type: "expense-category", id: "cat-2", expenseId: "outro", category: "Outros" },
    ];
    const result = removeExpenseAndUnlink(state, id);
    expect(result.expenses.map(item => item.id)).toEqual(["outro"]);
    expect(result.finance).toEqual([
      { ...state.finance[0], purchased: false }, state.finance[2],
    ]);
    expect(state.expenses).toHaveLength(2);
    expect(removeExpenseAndUnlink(result, id)).toEqual(result);
  });
});

it("mantém valores sem base em branco no CSV, sem inventar zeros", () => {
  const state = defaultState();
  state.bills.push({ id: "b", value: 40, month: "2026-11" });
  expect(projectionCsv(state, "2026-12").split("\n")[1]).toBe('"2026-12";"31";"";"";"";"";"";""');
  expect(historyCsv(state).split("\n")[1]).toBe('"2026-11";"40,00";"";"";""');
});

it("simula um aparelho novo e sua rotina detalhada sem editar o original", () => {
  const device: PowerAppliance = {
    id: "novo", name: "Ventilador", icon: "fan", enabled: true, uncertainty: 0.1,
    kind: "power", watts: 90, daysPerWeek: 7, hoursPerDay: 6,
    detailed: { weekdayHours: 6, saturdayHours: 20, sundayHours: 2 },
  };
  expect(adjustSimulatedUsage(device, 50)).toMatchObject({
    id: "novo", hoursPerDay: 9, detailed: { weekdayHours: 9, saturdayHours: 24, sundayHours: 3 },
  });
  expect(adjustSimulatedUsage(device, -100)).toMatchObject({ hoursPerDay: 0, detailed: { weekdayHours: 0, saturdayHours: 0, sundayHours: 0 } });
  expect(device.detailed?.saturdayHours).toBe(20);
});
