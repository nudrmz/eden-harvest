"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Minus, Plus, ShoppingBasket } from "lucide-react";
import { addToBasket, onBasketChange, readBasket } from "@/lib/basket/client";
import { pluralise } from "@/lib/listings/units";

/** Quantity picker + "Add to basket" for the listing page. */
export function AddToBasketButton({
  listingId,
  unit,
  minOrder
}: {
  listingId: string;
  unit: string;
  minOrder: number;
}) {
  const min = minOrder > 0 ? minOrder : 1;
  const [qty, setQty] = useState(min);
  const [inBasket, setInBasket] = useState<number | null>(null);
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    const sync = () => setInBasket(readBasket().find((i) => i.listingId === listingId)?.quantity ?? null);
    sync();
    return onBasketChange(sync);
  }, [listingId]);

  const step = min >= 1 ? 1 : min;

  return (
    <div className="mt-2">
      <div className="flex items-stretch gap-2">
        <div className="flex items-center rounded-xl border border-white/15 bg-black/20">
          <button
            type="button"
            aria-label="Less"
            onClick={() => setQty((q) => Math.max(min, Math.round((q - step) * 1000) / 1000))}
            className="px-3 py-3 text-white/80 disabled:opacity-30"
            disabled={qty <= min}
          >
            <Minus size={15} />
          </button>
          <span className="min-w-[3.5rem] text-center text-sm font-semibold text-white">
            {qty} <span className="font-normal text-white/60">{pluralise(unit, qty)}</span>
          </span>
          <button
            type="button"
            aria-label="More"
            onClick={() => setQty((q) => Math.round((q + step) * 1000) / 1000)}
            className="px-3 py-3 text-white/80"
          >
            <Plus size={15} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            addToBasket(listingId, qty);
            setJustAdded(true);
            window.setTimeout(() => setJustAdded(false), 2000);
          }}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-eden-gold/70 bg-[#F5C4421A] py-3 text-sm font-semibold text-eden-gold"
        >
          {justAdded ? <Check size={16} /> : <ShoppingBasket size={16} />}
          {justAdded ? "Added" : "Add to basket"}
        </button>
      </div>
      {inBasket ? (
        <p className="mt-2 text-center text-[length:calc(11px*var(--fs-small))] text-white/60">
          {inBasket} {pluralise(unit, inBasket)} in your basket ·{" "}
          <Link href="/basket" className="font-semibold text-eden-gold underline">
            View basket
          </Link>
        </p>
      ) : null}
    </div>
  );
}
