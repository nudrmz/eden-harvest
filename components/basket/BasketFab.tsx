"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ShoppingBasket } from "lucide-react";
import { onBasketChange, readBasket } from "@/lib/basket/client";

const HIDDEN_ON = ["/basket", "/checkout", "/admin", "/seller", "/login", "/register", "/orders", "/messages"];

/** Floating basket button, shown on shopping pages while the basket has items. */
export function BasketFab() {
  const pathname = usePathname() ?? "";
  const [count, setCount] = useState(0);

  useEffect(() => {
    const sync = () => setCount(readBasket().length);
    sync();
    return onBasketChange(sync);
  }, []);

  if (!count || HIDDEN_ON.some((p) => pathname.startsWith(p))) return null;

  return (
    <div className="pointer-events-none fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] left-1/2 z-30 w-full max-w-md -translate-x-1/2 px-4">
      <Link
        href="/basket"
        aria-label={`Basket, ${count} item${count === 1 ? "" : "s"}`}
        className="pointer-events-auto ml-auto flex w-fit items-center gap-2 rounded-full bg-eden-gold px-4 py-3 text-sm font-semibold text-[#0f1f0f] shadow-lg shadow-black/40"
      >
        <ShoppingBasket size={18} />
        Basket
        <span className="rounded-full bg-[#0f1f0f] px-2 py-0.5 text-xs text-eden-gold">{count}</span>
      </Link>
    </div>
  );
}
