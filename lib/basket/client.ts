"use client";

/**
 * The buyer's basket, kept in this browser (localStorage). Only listing ids
 * and quantities are stored; prices and availability are always re-checked
 * on the server at checkout.
 */

export interface BasketItem {
  listingId: string;
  quantity: number;
}

const KEY = "eh-basket-v1";
const EVENT = "eh-basket-change";
export const MAX_BASKET_ITEMS = 20;

export function readBasket(): BasketItem[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (i): i is BasketItem =>
          !!i && typeof i.listingId === "string" && typeof i.quantity === "number" && i.quantity > 0
      )
      .slice(0, MAX_BASKET_ITEMS);
  } catch {
    return [];
  }
}

function write(items: BasketItem[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_BASKET_ITEMS)));
  } catch {
    // Storage blocked (private mode): the basket just won't persist.
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Adds the listing, or raises its quantity if it's already in the basket. */
export function addToBasket(listingId: string, quantity: number): void {
  const items = readBasket();
  const existing = items.find((i) => i.listingId === listingId);
  if (existing) existing.quantity = Math.round((existing.quantity + quantity) * 1000) / 1000;
  else items.push({ listingId, quantity });
  write(items);
}

export function setBasketQuantity(listingId: string, quantity: number): void {
  write(readBasket().map((i) => (i.listingId === listingId ? { ...i, quantity } : i)));
}

export function removeFromBasket(listingId: string): void {
  write(readBasket().filter((i) => i.listingId !== listingId));
}

export function clearBasket(): void {
  write([]);
}

/** Calls back whenever the basket changes, in this tab or another. */
export function onBasketChange(callback: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) callback();
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}
