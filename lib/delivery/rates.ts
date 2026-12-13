/**
 * Delivery pricing. Each farm sets a simple rate card:
 *
 *   fee = base + (weight above the included kg) × per-kg rate
 *
 * with one rate for buyers in the farm's own state and one for other states.
 * When a delivery can't be priced (the farm doesn't cover that state, an
 * item's weight isn't known, or the parcel is over the farm's limit), those
 * items can't be checked out; the buyer is asked to message the farmer.
 */

import { parseUnit } from "@/lib/listings/units";

export interface ZoneRate {
  base: number;
  perKg: number;
}

export interface DeliveryRates {
  /** Kilograms covered by the base fee. */
  includedKg: number;
  /** null: the farm doesn't price deliveries within its own state. */
  sameState: ZoneRate | null;
  /** null: the farm doesn't price deliveries to other states. */
  otherStates: ZoneRate | null;
  /** The heaviest parcel the farm delivers. null: no limit. */
  maxKg: number | null;
}

export type DeliveryPrice =
  | { mode: "fixed"; fee: number; zone: "same" | "other"; weightKg: number }
  | { mode: "unavailable"; reason: string; weightKg: number | null };

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

function zone(v: unknown): ZoneRate | null {
  if (!v || typeof v !== "object") return null;
  const z = v as Record<string, unknown>;
  return { base: num(z.base), perKg: num(z.perKg) };
}

/** Reads a stored rate card; null when the farm hasn't set one up. */
export function parseRates(raw: unknown): DeliveryRates | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const rates: DeliveryRates = {
    includedKg: num(r.includedKg, 10),
    sameState: zone(r.sameState),
    otherStates: zone(r.otherStates),
    maxKg: r.maxKg === null || r.maxKg === undefined || r.maxKg === "" ? null : num(r.maxKg) || null
  };
  return rates.sameState || rates.otherStates ? rates : null;
}

/**
 * Kilograms in one unit of a listing, from its unit: "kg" → 1,
 * "bag (50 kg)" → 50, "crate (500 g)" → 0.5. Litres count as kilograms.
 * null when the unit doesn't say (e.g. "tuber" with no size).
 */
export function unitWeightKg(unit: string | null | undefined): number | null {
  const { base, size } = parseUnit(unit);
  const b = base.toLowerCase();
  if (!size) {
    if (b === "kg" || b === "litre") return 1;
    if (b === "tonne") return 1000;
    return null;
  }
  switch (size.measure) {
    case "g":
      return size.amount / 1000;
    case "tonne":
      return size.amount * 1000;
    default:
      return size.amount;
  }
}

/** Picker value for delivery abroad: every farm prices it with a quote. */
export const OUTSIDE_NIGERIA = "Outside Nigeria";

export function isOutsideNigeria(state: string | null | undefined): boolean {
  return (state ?? "").trim().toLowerCase() === OUTSIDE_NIGERIA.toLowerCase();
}

export function sameStateName(a: string | null | undefined, b: string | null | undefined): boolean {
  const clean = (s: string | null | undefined) =>
    (s ?? "")
      .toLowerCase()
      .replace(/\bstate\b/g, "")
      .replace(/[^a-z]/g, "");
  return Boolean(clean(a)) && clean(a) === clean(b);
}

export function priceDelivery(
  rates: DeliveryRates,
  farmState: string | null | undefined,
  buyerState: string,
  weightKg: number | null
): DeliveryPrice {
  const same = sameStateName(farmState, buyerState);
  const rate = same ? rates.sameState : rates.otherStates;
  if (!rate) {
    return {
      mode: "unavailable",
      reason: same ? `This farm doesn't deliver within ${buyerState}.` : `This farm doesn't deliver to ${buyerState}.`,
      weightKg
    };
  }
  if (weightKg === null) {
    return { mode: "unavailable", reason: "Delivery can't be worked out because an item's weight isn't listed.", weightKg };
  }
  if (rates.maxKg && weightKg > rates.maxKg) {
    return { mode: "unavailable", reason: `This farm delivers up to ${rates.maxKg} kg per order.`, weightKg };
  }
  const extraKg = Math.max(0, weightKg - rates.includedKg);
  const fee = Math.round((rate.base + Math.ceil(extraKg) * rate.perKg) * 100) / 100;
  return { mode: "fixed", fee, zone: same ? "same" : "other", weightKg };
}

export function formatKg(kg: number): string {
  return `${Number.isInteger(kg) ? kg : Number(kg.toFixed(1))} kg`;
}
