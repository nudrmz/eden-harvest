"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Lock, Minus, Plus, ShieldCheck, ShoppingBasket, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/supabase/hooks";
import { money } from "@/lib/orders/format";
import { pluralise } from "@/lib/listings/units";
import { trackEvent } from "@/lib/analytics/google";
import { AFRICAN_STATES_BY_CODE } from "@/lib/data/african-states";
import { formatKg, OUTSIDE_NIGERIA } from "@/lib/delivery/rates";
import {
  onBasketChange,
  readBasket,
  removeFromBasket,
  setBasketQuantity,
  type BasketItem
} from "@/lib/basket/client";

interface Line {
  listingId: string;
  productName: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  minOrder: number;
  photoUrl: string | null;
  subtotal: number;
  currency: string;
}
interface Farm {
  sellerId: string;
  farmName: string;
  farmState: string | null;
  deliveryNote: string | null;
  lines: Line[];
  produce: number;
  delivery: number;
  deliveryMode: "fixed" | "flat" | "quoted" | "unavailable" | "quote_requested" | "needs_state";
  deliveryDetail: string | null;
  weightKg: number | null;
  canRequestQuote: boolean;
  quote: { id: string; status: string; amount: number | null; expiresAt: string | null; note: string | null } | null;
}
interface Problem {
  listingId: string;
  productName: string | null;
  message: string;
}
interface Quote {
  farms: Farm[];
  problems: Problem[];
  currency: string;
  produce: number;
  delivery: number;
  total: number;
  needsState: boolean;
  blocked: boolean;
}

const STATES = [...(AFRICAN_STATES_BY_CODE.NG ?? [])].sort((a, b) => a.localeCompare(b));
const STATE_KEY = "eh-delivery-state";

const field = "eden-field-input !px-4 !py-3 !text-base";
const label = "mb-1 block text-sm font-medium text-[var(--text-secondary)]";

export default function BasketPage() {
  const { user, loading: authLoading } = useAuth();
  const [items, setItems] = useState<BasketItem[] | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [askNote, setAskNote] = useState("");
  const [askBusy, setAskBusy] = useState(false);

  useEffect(() => {
    try {
      setState(window.localStorage.getItem(STATE_KEY) ?? "");
    } catch {
      // storage blocked
    }
  }, []);

  function chooseState(next: string) {
    setState(next);
    try {
      window.localStorage.setItem(STATE_KEY, next);
    } catch {
      // storage blocked
    }
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setItems(readBasket());
    sync();
    return onBasketChange(sync);
  }, []);

  const refreshQuote = useCallback(async (basket: BasketItem[], buyerState: string) => {
    if (!basket.length) {
      setQuote(null);
      return;
    }
    setQuoting(true);
    try {
      const res = await fetch("/api/basket/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: basket, state: buyerState })
      });
      const body = (await res.json()) as Quote & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "Couldn't load your basket.");
      setQuote(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load your basket.");
    } finally {
      setQuoting(false);
    }
  }, []);

  useEffect(() => {
    if (items) void refreshQuote(items, state);
  }, [items, state, refreshQuote]);

  useEffect(() => {
    if (user?.full_name && !name) setName(user.full_name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  function change(line: Line, direction: 1 | -1) {
    const step = line.minOrder >= 1 ? 1 : line.minOrder;
    const next = Math.round((line.quantity + direction * step) * 1000) / 1000;
    if (next < line.minOrder) return;
    setBasketQuantity(line.listingId, next);
  }

  const abroad = state === OUTSIDE_NIGERIA;

  async function askForPrice(farm: Farm) {
    if (abroad && askNote.trim().length < 3) {
      setError("Tell the farm which country and city to deliver to.");
      return;
    }
    setAskBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/delivery-quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sellerId: farm.sellerId,
          state,
          area: abroad ? askNote : address || null,
          note: abroad ? (address ? `Address: ${address}` : null) : askNote,
          items: farm.lines.map((l) => ({ listingId: l.listingId, quantity: l.quantity }))
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn't send the request.");
      setAsking(null);
      setAskNote("");
      if (items) await refreshQuote(items, state);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the request.");
    } finally {
      setAskBusy(false);
    }
  }

  async function pay() {
    if (!items?.length || !quote) return;
    setError(null);
    setBusy(true);
    const lines = quote.farms.flatMap((f) => f.lines);
    trackEvent("begin_checkout", {
      currency: quote.currency,
      value: quote.total,
      items: lines.map((l) => ({ item_id: l.listingId, item_name: l.productName, price: l.unitPrice, quantity: l.quantity }))
    });
    try {
      const res = await fetch("/api/basket/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, state, deliveryName: name, deliveryPhone: phone, deliveryAddress: address, note })
      });
      const body = (await res.json()) as { paymentUrl?: string; error?: string; problems?: Problem[] };
      if (!res.ok || !body.paymentUrl) {
        if (body.problems) setQuote((q) => (q ? { ...q, problems: body.problems ?? [] } : q));
        throw new Error(body.error ?? "Couldn't start payment.");
      }
      window.location.href = body.paymentUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start payment.");
      setBusy(false);
    }
  }

  const problemFor = (id: string) => quote?.problems.find((p) => p.listingId === id);
  const orphanProblems = (quote?.problems ?? []).filter(
    (p) => !quote?.farms.some((f) => f.lines.some((l) => l.listingId === p.listingId))
  );
  const lineCount = quote?.farms.reduce((n, f) => n + f.lines.length, 0) ?? 0;
  const canPay = Boolean(quote && lineCount > 0 && quote.problems.length === 0 && !quote.blocked && !quoting);

  return (
    <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 pb-16 pt-6 text-[var(--text-primary)]">
      <Link href="/browse" className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
        <ArrowLeft size={16} /> Keep shopping
      </Link>
      <h1 className="mt-4 font-heading text-2xl font-bold">Your basket</h1>

      {items === null ? (
        <p className="mt-6 text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : items.length === 0 ? (
        <div className="glass-card mt-6 p-6 text-center text-sm text-[var(--text-secondary)]">
          <ShoppingBasket className="mx-auto mb-2" size={28} />
          Your basket is empty.
          <Link href="/browse" className="mt-2 block font-semibold text-eden-gold">
            Browse produce
          </Link>
        </div>
      ) : (
        <>
          {orphanProblems.map((p) => (
            <div
              key={p.listingId}
              className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#F0959540] bg-[#F0959512] p-3 text-sm"
            >
              <p>
                <span className="font-semibold">{p.productName ?? "An item"}</span>:{" "}
                <span className="text-[#F09595]">{p.message}</span>
              </p>
              <button
                type="button"
                onClick={() => removeFromBasket(p.listingId)}
                className="shrink-0 text-xs font-semibold text-[#F09595] underline"
              >
                Remove
              </button>
            </div>
          ))}

          {quote?.farms.map((farm) => (
            <section key={farm.sellerId} className="glass-card mt-4 p-3">
              <p className="font-semibold">{farm.farmName}</p>
              <ul className="mt-2 divide-y divide-white/10">
                {farm.lines.map((line) => {
                  const problem = problemFor(line.listingId);
                  return (
                    <li key={line.listingId} className="flex gap-3 py-3">
                      {line.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={line.photoUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                      ) : (
                        <div className="h-14 w-14 shrink-0 rounded-lg bg-white/5" />
                      )}
                      <div className="min-w-0 flex-1">
                        <Link href={`/listing/${line.listingId}`} className="block truncate text-sm font-semibold">
                          {line.productName}
                        </Link>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {money(line.unitPrice, line.currency)} / {line.unit}
                        </p>
                        <div className="mt-1.5 flex items-center gap-2">
                          <div className="flex items-center rounded-lg border border-white/15">
                            <button
                              type="button"
                              aria-label="Less"
                              disabled={line.quantity <= line.minOrder}
                              onClick={() => change(line, -1)}
                              className="px-2 py-1.5 disabled:opacity-30"
                            >
                              <Minus size={13} />
                            </button>
                            <span className="min-w-[3rem] text-center text-xs font-semibold">
                              {line.quantity} {pluralise(line.unit, line.quantity)}
                            </span>
                            <button type="button" aria-label="More" onClick={() => change(line, 1)} className="px-2 py-1.5">
                              <Plus size={13} />
                            </button>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${line.productName}`}
                            onClick={() => removeFromBasket(line.listingId)}
                            className="p-1.5 text-[var(--text-tertiary)]"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                        {problem ? <p className="mt-1 text-xs text-[#F09595]">{problem.message}</p> : null}
                      </div>
                      <p className="text-sm font-semibold">{money(line.subtotal, line.currency)}</p>
                    </li>
                  );
                })}
              </ul>
              <div className="flex justify-between gap-3 border-t border-white/10 pt-2 text-xs text-[var(--text-secondary)]">
                <span>
                  Delivery from {farm.farmName}
                  {farm.weightKg ? ` · ${formatKg(farm.weightKg)}` : ""}
                  {(farm.deliveryMode === "fixed" || farm.deliveryMode === "quoted") && farm.deliveryDetail
                    ? ` · ${farm.deliveryDetail}`
                    : ""}
                </span>
                <span className="shrink-0 font-semibold">
                  {farm.deliveryMode === "unavailable"
                    ? "Price needed"
                    : farm.deliveryMode === "quote_requested"
                      ? "Waiting for farm"
                      : farm.deliveryMode === "needs_state"
                        ? "Choose state"
                        : farm.delivery
                          ? money(farm.delivery, quote.currency)
                          : "Included"}
                </span>
              </div>
              {farm.deliveryMode === "quoted" && farm.quote ? (
                <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
                  {farm.quote.note ? `${farm.quote.note} · ` : ""}
                  {farm.quote.expiresAt ? `Price held until ${new Date(farm.quote.expiresAt).toLocaleDateString()}` : ""}
                </p>
              ) : null}
              {farm.deliveryMode === "quote_requested" ? (
                <p className="mt-1 rounded-lg bg-[#FAC77514] px-2 py-1.5 text-[11px] text-[#FAC775]">
                  {farm.deliveryDetail} We&apos;ll email you when it arrives. You haven&apos;t paid anything yet.
                </p>
              ) : null}
              {farm.deliveryMode === "unavailable" ? (
                <div className="mt-1 space-y-2 rounded-lg bg-[#FAC77514] px-2.5 py-2 text-[11px] text-[#FAC775]">
                  <p>
                    {farm.deliveryDetail}
                    {farm.canRequestQuote ? " Ask the farm for a delivery price; you pay nothing until they reply." : ""}
                  </p>
                  {farm.canRequestQuote ? (
                    !user ? (
                      <Link href="/login?redirect=/basket" className="font-semibold underline">
                        Sign in to ask for a price
                      </Link>
                    ) : !state ? (
                      <p className="font-semibold">Choose the delivery state below first.</p>
                    ) : asking === farm.sellerId ? (
                      <div className="space-y-2">
                        <input
                          value={askNote}
                          onChange={(e) => setAskNote(e.target.value)}
                          maxLength={300}
                          placeholder={abroad ? "Country and city, e.g. London, UK (required)" : "Optional note, e.g. city or when you need it"}
                          className="w-full rounded-lg border border-white/15 bg-black/20 px-3 py-2 text-xs text-[var(--text-primary)]"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={askBusy}
                            onClick={() => void askForPrice(farm)}
                            className="flex-1 rounded-lg bg-[#1D9E75] py-2 text-xs font-semibold text-white disabled:opacity-60"
                          >
                            {askBusy ? "Sending…" : `Send to ${farm.farmName}`}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAsking(null)}
                            className="rounded-lg border border-white/15 px-3 py-2 text-xs text-[var(--text-secondary)]"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAsking(farm.sellerId)}
                        className="rounded-lg border border-[#FAC775]/60 px-3 py-1.5 text-xs font-semibold"
                      >
                        Ask {farm.farmName} for a delivery price
                      </button>
                    )
                  ) : null}
                </div>
              ) : null}
              {farm.deliveryNote ? (
                <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">{farm.deliveryNote}</p>
              ) : null}
            </section>
          ))}

          {lineCount > 0 ? (
            <>
              <section className="mt-5 space-y-4">
                <div>
                  <label className={label}>Delivery state</label>
                  <p className="-mt-0.5 mb-1.5 text-xs text-[var(--text-tertiary)]">
                    Buying from abroad? Choose the Nigerian state you&apos;re sending to, or &ldquo;Outside Nigeria&rdquo; to ask farms for an international price.
                  </p>
                  <select value={state} onChange={(e) => chooseState(e.target.value)} className={field}>
                    <option value="">Choose the delivery state…</option>
                    {STATES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value={OUTSIDE_NIGERIA}>{OUTSIDE_NIGERIA} (price on request)</option>
                  </select>
                  {quote?.needsState && !state ? (
                    <p className="mt-1 text-xs text-[#FAC775]">Choose the delivery state to see delivery prices.</p>
                  ) : null}
                </div>
                <div>
                  <label className={label}>Full name for delivery</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={field} />
                </div>
                <div>
                  <label className={label}>Phone number for the delivery driver</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    type="tel"
                    maxLength={40}
                    placeholder="+234…"
                    className={field}
                  />
                </div>
                <div>
                  <label className={label}>Delivery address</label>
                  <textarea
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    rows={3}
                    maxLength={500}
                    placeholder="House number, street, area, city, state"
                    className={`${field} resize-none`}
                  />
                </div>
                <div>
                  <label className={label}>
                    Note for the farmers <span className="font-normal">(optional)</span>
                  </label>
                  <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={field} />
                </div>
              </section>

              {quote ? (
                <section className="glass-card mt-5 space-y-2 p-4 text-sm">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Produce</span>
                    <span>{money(quote.produce, quote.currency)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">
                      Delivery{quote.farms.length > 1 ? ` (${quote.farms.length} farms)` : ""}
                    </span>
                    <span>
                      {quote.needsState
                        ? "Choose state"
                        : quote.blocked
                          ? "Waiting on a price"
                          : quote.delivery
                            ? money(quote.delivery, quote.currency)
                            : "Included"}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-white/10 pt-2 text-base font-bold">
                    <span>Total</span>
                    <span className="text-eden-gold">{money(quote.total, quote.currency)}</span>
                  </div>
                </section>
              ) : null}

              {quote && quote.farms.length > 1 ? (
                <p className="mt-3 text-xs text-[var(--text-tertiary)]">
                  You pay once. Each farm sends its own parcel and gets its own order, so you can track and confirm each
                  one separately.
                </p>
              ) : null}

              <div className="mt-4 flex gap-2 rounded-xl border border-[#1D9E75]/40 bg-[#1D9E75]/10 p-3 text-xs text-[var(--text-secondary)]">
                <ShieldCheck size={18} className="shrink-0 text-[#1D9E75]" />
                <p>
                  <span className="font-semibold text-[var(--text-primary)]">Buyer Protection.</span> We hold your
                  payment until you confirm each order arrived as described.{" "}
                  <Link href="/buyer-protection" className="underline">
                    How it works
                  </Link>
                </p>
              </div>

              {error ? <p className="mt-3 text-sm text-[#F09595]">{error}</p> : null}
              {!authLoading && !user ? (
                <Link
                  href="/login?redirect=/basket"
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1D9E75] py-3.5 font-semibold text-white"
                >
                  Sign in to pay
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void pay()}
                  disabled={busy || !canPay}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1D9E75] py-3.5 font-semibold text-white disabled:opacity-60"
                >
                  <Lock size={16} />
                  {busy
                    ? "Opening secure payment…"
                    : quote?.problems.length
                      ? "Fix the items above to pay"
                      : quote?.needsState
                        ? "Choose the delivery state to pay"
                        : quote?.blocked
                          ? "Waiting for a delivery price"
                      : `Pay ${quote ? money(quote.total, quote.currency) : ""}`}
                </button>
              )}
              <p className="mt-2 text-center text-xs text-[var(--text-tertiary)]">
                Secure card, bank transfer or USSD payment by Paystack.
              </p>
            </>
          ) : null}
        </>
      )}
    </main>
  );
}
