"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Truck } from "lucide-react";
import { money, when } from "@/lib/orders/format";
import { formatKg } from "@/lib/delivery/rates";
import { pluralise, parseUnit } from "@/lib/listings/units";

interface QuoteItem {
  productName: string;
  unit: string;
  quantity: number;
  weightKg: number | null;
}
interface Quote {
  id: string;
  status: "requested" | "quoted" | "declined" | "accepted";
  buyerState: string;
  buyerArea: string | null;
  buyerNote: string | null;
  weightKg: number | null;
  amount: number | null;
  currency: string;
  sellerNote: string | null;
  expiresAt: string | null;
  createdAt: string;
  items: QuoteItem[];
}

const field = "eden-field-input !px-4 !py-3 !text-base";

const STATUS: Record<Quote["status"], string> = {
  requested: "Needs your price",
  quoted: "Price sent – waiting for buyer",
  declined: "You said you can't deliver",
  accepted: "Buyer paid – see Orders"
};

/** Farmer: buyers asking for a delivery price before they pay. */
export default function SellerQuotesPage() {
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [farmState, setFarmState] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/seller/delivery-quotes", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn't load requests.");
      setQuotes(body.quotes);
      setFarmState(body.farmState);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load requests.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function reply(id: string, action: "quote" | "decline") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/seller/delivery-quotes/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, amount: Number(amount), note })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn't send.");
      setOpenId(null);
      setAmount("");
      setNote("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send.");
    } finally {
      setBusy(false);
    }
  }

  const waiting = quotes?.filter((q) => q.status === "requested").length ?? 0;

  return (
    <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 pb-16 pt-6 text-[var(--text-primary)]">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
        <ArrowLeft size={16} /> Dashboard
      </Link>
      <h1 className="mt-4 flex items-center gap-2 font-heading text-2xl font-bold">
        <Truck size={22} className="text-eden-gold" /> Delivery requests
      </h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        When the app can&apos;t work out delivery for a basket, the buyer asks you for a price here. They pay for the
        produce and your delivery price together once you reply.
      </p>

      {error ? <p className="mt-4 rounded-xl border border-[#F0959540] bg-[#F0959518] p-3 text-sm text-[#F09595]">{error}</p> : null}
      {!quotes && !error ? <p className="mt-6 text-sm text-[var(--text-secondary)]">Loading…</p> : null}
      {quotes && !quotes.length ? (
        <p className="glass-card mt-6 p-5 text-center text-sm text-[var(--text-secondary)]">No delivery requests yet.</p>
      ) : null}
      {waiting ? <p className="mt-4 text-sm font-semibold text-eden-gold">{waiting} waiting for your price</p> : null}

      <ul className="mt-3 space-y-3">
        {quotes?.map((q) => (
          <li key={q.id} className={`glass-card p-4 text-sm ${q.status === "requested" ? "border border-[#FAC775]/40" : ""}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold">
                  {q.buyerState === "Outside Nigeria" ? `Abroad: ${q.buyerArea ?? "country not given"}` : `To ${q.buyerState}`}
                  {farmState && q.buyerState.toLowerCase() === farmState.toLowerCase() ? " (your state)" : ""}
                </p>
                <p className="text-xs text-[var(--text-tertiary)]">{when(q.createdAt)}</p>
              </div>
              <span className={`text-xs font-semibold ${q.status === "requested" ? "text-eden-gold" : "text-[var(--text-secondary)]"}`}>
                {STATUS[q.status]}
              </span>
            </div>
            <ul className="mt-2 space-y-0.5 text-[var(--text-secondary)]">
              {q.items.map((i, idx) => (
                <li key={idx}>
                  {i.quantity} {pluralise(parseUnit(i.unit).base, i.quantity)} × {i.productName}
                  {i.weightKg ? ` · ${formatKg(i.weightKg)}` : ""}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-[var(--text-tertiary)]">
              {q.weightKg ? `About ${formatKg(q.weightKg)} in total.` : "Total weight unknown (some items have no size)."}
            </p>
            {q.buyerArea && q.buyerState !== "Outside Nigeria" ? <p className="mt-1 text-xs">Delivery area: {q.buyerArea}</p> : null}
            {q.buyerState === "Outside Nigeria" ? (
              <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                International delivery: include shipping, packaging and any export paperwork in your price, or say you
                can&apos;t deliver.
              </p>
            ) : null}
            {q.buyerNote ? <p className="mt-1 text-xs">Buyer&apos;s note: {q.buyerNote}</p> : null}
            {q.status === "quoted" ? (
              <p className="mt-2">
                You quoted <span className="font-semibold">{money(q.amount, q.currency)}</span>
                {q.expiresAt ? ` · held until ${when(q.expiresAt)}` : ""}
              </p>
            ) : null}
            {q.status === "declined" && q.sellerNote ? <p className="mt-2 text-xs">Your note: {q.sellerNote}</p> : null}

            {q.status === "requested" || q.status === "quoted" ? (
              openId === q.id ? (
                <div className="mt-3 space-y-2">
                  <input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder={`Delivery price (${q.currency})`}
                    className={field}
                  />
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={300}
                    placeholder="Optional: courier and timing, e.g. GIG, 3–4 days"
                    className={field}
                  />
                  <button
                    type="button"
                    disabled={busy || !(Number(amount) >= 0) || amount === ""}
                    onClick={() => void reply(q.id, "quote")}
                    className="w-full rounded-xl bg-[#1D9E75] py-3 font-semibold text-white disabled:opacity-60"
                  >
                    {busy ? "Sending…" : "Send price to buyer"}
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void reply(q.id, "decline")}
                      className="flex-1 rounded-xl border border-[#F09595]/50 py-2.5 text-xs font-semibold text-[#F09595] disabled:opacity-60"
                    >
                      I can&apos;t deliver this
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenId(null)}
                      className="flex-1 rounded-xl border border-white/15 py-2.5 text-xs text-[var(--text-secondary)]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setOpenId(q.id);
                    setAmount(q.amount ? String(q.amount) : "");
                    setNote(q.sellerNote ?? "");
                  }}
                  className="mt-3 w-full rounded-xl bg-[#1D9E75] py-2.5 font-semibold text-white"
                >
                  {q.status === "quoted" ? "Change price" : "Reply with a price"}
                </button>
              )
            ) : null}
          </li>
        ))}
      </ul>
    </main>
  );
}
