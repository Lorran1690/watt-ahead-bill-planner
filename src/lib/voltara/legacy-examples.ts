import { defaultState, legacyExampleAppliances, legacyExampleReference } from "./defaults";
import type { VoltaraState } from "./types";

function canonical(value: unknown): string {
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    return "{" + Object.keys(record).sort().filter(key => record[key] !== undefined)
      .map(key => JSON.stringify(key) + ":" + canonical(record[key])).join(",") + "}";
  }
  return JSON.stringify(value) ?? "";
}

const exampleById = new Map(legacyExampleAppliances().map(a => [a.id, canonical(a)]));

export function removeLegacyExamples(state: VoltaraState): VoltaraState {
  const appliances = state.appliances.filter(a => exampleById.get(a.id) !== canonical(a));
  const originalReference = state.settings.referenceValue === legacyExampleReference.referenceValue
    && state.settings.referenceMonth === legacyExampleReference.referenceMonth;
  if (appliances.length === state.appliances.length && !originalReference) return state;
  return { ...state, appliances, settings: { ...state.settings,
    ...(originalReference ? { referenceValue: 0, referenceMonth: "" } : {}),
  } };
}

// Only switch over an exact, untouched local starter profile automatically.
export function isUntouchedLegacyProfile(state: VoltaraState): boolean {
  const initial = defaultState();
  return !state.bills.length && !state.waterBills.length && !state.expenses.length
    && !state.finance?.length && state.residualUncertainty === initial.residualUncertainty
    && canonical(state.settings) === canonical({ ...initial.settings, region: "RJ", ...legacyExampleReference })
    && state.appliances.length === exampleById.size
    && state.appliances.every(a => exampleById.get(a.id) === canonical(a));
}
