import type { Appliance } from "./types";

/** Scenarios change usage, never the stored appliance or the household residual. */
export function adjustSimulatedUsage(appliance: Appliance, percentage: number): Appliance {
  const factor = 1 + Math.max(-100, Math.min(100, percentage)) / 100;
  const hours = (value: number) => Math.min(24, value * factor);
  if (appliance.kind === "power") {
    const d = appliance.detailed;
    return {
      ...appliance, hoursPerDay: hours(appliance.hoursPerDay),
      ...(d ? { detailed: {
        weekdayHours: hours(d.weekdayHours), saturdayHours: hours(d.saturdayHours),
        sundayHours: hours(d.sundayHours),
      }} : {}),
    };
  }
  if (appliance.kind === "monthly") return { ...appliance, kwhPerMonth: Math.min(5000, appliance.kwhPerMonth * factor) };
  return { ...appliance, usesPerWeek: Math.min(70, appliance.usesPerWeek * factor) };
}
