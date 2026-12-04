import type { VoltaraState } from "./types";

export const shoppingExpenseId = (id: string) => "shop-" + id;

/** Delete the launch, unlink its category and make the purchased item actionable again. */
export function removeExpenseAndUnlink(state: VoltaraState, expenseId: string): VoltaraState {
  const finance = state.finance
    ?.filter(item => item.type !== "expense-category" || item.expenseId !== expenseId)
    .map(item => item.type === "shopping" && shoppingExpenseId(item.id) === expenseId
      ? { ...item, purchased: false } : item);
  return {
    ...state,
    expenses: state.expenses.filter(item => item.id !== expenseId),
    ...(finance ? { finance } : {}),
  };
}
