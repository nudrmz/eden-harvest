"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Lock, ShieldCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/lib/supabase/hooks";
import { money } from "@/lib/orders/format";
import { pluralise } from "@/lib/listings/units";
import { trackEvent } from "@/lib/analytics/google";
import { AFRICAN_STATES_BY_CODE } from "@/lib/data/african-states";
import { formatKg, OUTSIDE_NIGERIA } from "@/lib/delivery/rates";
import { addToBasket } from "@/lib/basket/client";

interface CheckoutListing {
  id: string;
  product_name: string;
  price_local: number;
  price_currency_code: string;
  unit: string;
  min_order_quantity: number | null;
  delivery_fee: number | null;
  delivery_note: string | null;
  photo_url: string | null;
  seller_id: string;
}

interface FarmQuote {
  produce: number;
  delivery: number;
  deliveryMode: "fixed" | "flat" | "quoted" | "unavailable" | "quote_requested" | "needs_state";
  deliveryDetail: string | null;
  weightKg: number | null;
}

const STATES = [...(AFRICAN_STATES_BY_CODE.NG ?? [])].sort((a, b) => a.localeCompare(b));
const STATE_KEY = "eh-delivery-state";

const field = "eden-field-input !px-4 !py-3 !text-base";
const label = "mb-1 block text-sm font-medium text-[var(--text-secondary)]";

export default function CheckoutPage() {
  const { listingId } = useParams<{ listingId: string }>();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [listing, setListing] = useState<CheckoutListing | null>(null);
  const [farm, setFarm] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [quantity, setQuantity] = useState("1");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState("");
  const [farmQuote, setFarmQuote] = useState<FarmQuote | null>(null);

  useEffect(() => {
    try {
      setState(window.localStorage.getItem(STATE_KEY) ?? "");
    } catch {
      // storage blocked
    }
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) router.replace(`/login?redirect=${encodeURIComponent(`/checkout/${listingId}`)}`);
  }, [authLoading, user, router, listingId]);

  useEffect(() => {
    const supabase = createClient();
    void (async () => {
      const { data } = await supabase
        .from("listings")
        .select("id, product_name, price_local, price_currency_code, unit, min_order_quantity, delivery_fee, delivery_note, photo_url, seller_id")
        .eq("id", listingId)
        .eq("is_active", true)
        .maybeSingle();
      if (data) {
        setListing(data as CheckoutListing);
        setQuantity(String(Number(data.min_order_quantity) || 1));
        const { data: s } = await supabase.from("seller_profiles").select("farm_name").eq("id", data.seller_id).maybeSingle();
        setFarm((s?.farm_name as string) ?? "");
      }
      setLoading(false);
    })();
  }, [listingId]);

  useEffect(() => {
    if (user?.full_name && !name) setName(user.full_name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const qty = Number(quantity);
  const minOrder = Number(listing?.min_order_quantity) || 1;
  // Delivery depends on the buyer's state and the parcel's weight: priced on the server.
  useEffect(() => {
    if (!listing || !Number.isFinite(qty) || qty <= 0) return;
    const t = window.setTimeout(() => {
      void fetch("/api/basket/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [{ listingId: listing.id, quantity: qty }], state })
      })
        .then((r) => r.json())
        .then((b: { farms?: FarmQuote[] }) => setFarmQuote(b.farms?.[0] ?? null))
        .catch(() => setFarmQuote(null));
    }, 300);
    return () => window.clearTimeout(t);
  }, [listing, qty, state]);

  const amounts = useMemo(() => {
    if (!listing) return null;
    const subtotal = Math.round(Number(listing.price_local) * (Number.isFinite(qty) ? qty : 0) * 100) / 100;
    const delivery = farmQuote ? farmQuote.delivery : 0;
    return { subtotal, delivery, total: Math.round((subtotal + delivery) * 100) / 100 };
  }, [listing, qty, farmQuote]);
  const needsState = farmQuote?.deliveryMode === "needs_state";
  const needsPrice = farmQuote?.deliveryMode === "unavailable" || farmQuote?.deliveryMode === "quote_requested";
  const currency = listing?.price_currency_code ?? "NGN";

  async function pay() {
    setError(null);
    if (!listing) return;
    if (!Number.isFinite(qty) || qty < minOrder) {
      setError(`The minimum order is ${minOrder} ${pluralise(listing.unit, minOrder)}.`);
      return;
    }
    setBusy(true);
    trackEvent("begin_checkout", {
      currency,
      value: amounts?.total ?? 0,
      items: [{ item_id: listing.id, item_name: listing.product_name, price: Number(listing.price_local), quantity: qty }]
    });
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId, quantity: qty, state, deliveryName: name, deliveryPhone: phone, deliveryAddress: address, note })
      });
      const body = (await res.json()) as { paymentUrl?: string; error?: string };
      if (!res.ok || !body.paymentUrl) throw new Error(body.error ?? "Couldn't start payment.");
      window.location.href = body.paymentUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't start payment.");
      setBusy(false);
    }
  }

  if (loading || authLoading) {
    return <main className="app-shell mx-auto min-h-screen max-w-md px-4 pt-10 text-sm text-[var(--text-secondary)]">Loading…</main>;
  }
  if (!listing) {
    return (
      <main className="app-shell mx-auto min-h-screen max-w-md px-4 pt-10 text-[var(--text-primary)]">
        <p>This listing isn&apos;t available any more.</p>
        <Link href="/browse" className="mt-3 inline-block text-eden-gold underline">Browse produce</Link>
      </main>
    );
  }
  if (currency !== "NGN") {
    return (
      <main className="app-shell mx-auto min-h-screen max-w-md px-4 pt-10 text-[var(--text-primary)]">
        <p>In-app checkout is only open for listings priced in Naira for now. Please message the farmer instead.</p>
        <Link href={`/listing/${listing.id}`} className="mt-3 inline-block text-eden-gold underline">Back to listing</Link>
      </main>
    );
  }

  return (
    <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 pb-16 pt-6 text-[var(--text-primary)]">
      <Link href={`/listing/${listing.id}`} className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
        <ArrowLeft size={16} /> Back to listing
      </Link>
      <h1 className="mt-4 font-heading text-2xl font-bold">Checkout</h1>

      <section className="glass-card mt-4 flex gap-3 p-3">
        {listing.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={listing.photo_url} alt="" className="h-16 w-16 shrink-0 rounded-xl object-cover" />
        ) : null}
        <div className="min-w-0">
          <p className="font-semibold">{listing.product_name}</p>
          <p className="text-sm text-[var(--text-secondary)]">{farm}</p>
          <p className="mt-1 text-sm font-semibold text-eden-gold">
            {money(listing.price_local, currency)} / {listing.unit}
          </p>
        </div>
      </section>

      <section className="mt-4 space-y-4">
        <div>
          <label className={label}>Quantity ({pluralise(listing.unit, 2)}) · minimum {minOrder}</label>
          <input value={quantity} onChange={(e) => setQuantity(e.target.value)} type="number" inputMode="decimal" min={minOrder} step="any" className={field} />
        </div>
        <div>
          <label className={label}>Delivery state</label>
                  <p className="-mt-0.5 mb-1.5 text-xs text-[var(--text-tertiary)]">
                    Buying from abroad? Choose the Nigerian state you&apos;re sending to, or &ldquo;Outside Nigeria&rdquo; to ask farms for an international price.
                  </p>
          <select
            value={state}
            onChange={(e) => {
              setState(e.target.value);
              try {
                window.localStorage.setItem(STATE_KEY, e.target.value);
              } catch {
                // storage blocked
              }
            }}
            className={field}
          >
            <option value="">Choose the delivery state…</option>
            {STATES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
                    <option value={OUTSIDE_NIGERIA}>{OUTSIDE_NIGERIA} (price on request)</option>
          </select>
        </div>
        <div>
          <label className={label}>Full name for delivery</label>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={field} />
        </div>
        <div>
          <label className={label}>Phone number for the delivery driver</label>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" maxLength={40} placeholder="+234…" className={field} />
        </div>
        <div>
          <label className={label}>Delivery address</label>
          <textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={3} maxLength={500} placeholder="House number, street, area, city, state" className={`${field} resize-none`} />
          {listing.delivery_note ? <p className="mt-1 text-xs text-[var(--text-tertiary)]">Farmer&apos;s delivery info: {listing.delivery_note}</p> : null}
        </div>
        <div>
          <label className={label}>Note for the farmer <span className="font-normal">(optional)</span></label>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={field} />
        </div>
      </section>

      {amounts ? (
        <section className="glass-card mt-5 space-y-2 p-4 text-sm">
          <div className="flex justify-between"><span className="text-[var(--text-secondary)]">Produce</span><span>{money(amounts.subtotal, currency)}</span></div>
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">
              Delivery
              {farmQuote?.weightKg ? ` · ${formatKg(farmQuote.weightKg)}` : ""}
              {farmQuote?.deliveryMode === "fixed" && farmQuote.deliveryDetail ? ` · ${farmQuote.deliveryDetail}` : ""}
            </span>
            <span>
              {needsState
                ? "Choose state"
                : needsPrice
                  ? "Price needed"
                  : amounts.delivery
                    ? money(amounts.delivery, currency)
                    : "Included"}
            </span>
          </div>
          {needsPrice ? (
            <div className="space-y-2 rounded-lg bg-[#FAC77514] px-2.5 py-2 text-[11px] text-[#FAC775]">
              <p>
                {farmQuote?.deliveryDetail} Add it to your basket and ask {farm || "the farm"} for a delivery price; you pay
                nothing until they reply.
              </p>
              <button
                type="button"
                onClick={() => {
                  if (listing && Number.isFinite(qty) && qty > 0) addToBasket(listing.id, qty);
                  router.push("/basket");
                }}
                className="rounded-lg border border-[#FAC775]/60 px-3 py-1.5 text-xs font-semibold"
              >
                Add to basket &amp; ask for a price
              </button>
            </div>
          ) : null}
          <div className="flex justify-between border-t border-white/10 pt-2 text-base font-bold">
            <span>Total</span><span className="text-eden-gold">{money(amounts.total, currency)}</span>
          </div>
        </section>
      ) : null}

      <div className="mt-4 flex gap-2 rounded-xl border border-[#1D9E75]/40 bg-[#1D9E75]/10 p-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck size={18} className="shrink-0 text-[#1D9E75]" />
        <p>
          <span className="font-semibold text-[var(--text-primary)]">Buyer Protection.</span> We hold your payment until you confirm
          the order arrived as described. If it doesn&apos;t, report a problem and we&apos;ll put it right.{" "}
          <Link href="/buyer-protection" className="underline">How it works</Link>
        </p>
      </div>

      {error ? <p className="mt-3 text-sm text-[#F09595]">{error}</p> : null}
      <button
        type="button"
        onClick={() => void pay()}
        disabled={busy || needsState || needsPrice}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1D9E75] py-3.5 font-semibold text-white disabled:opacity-60"
      >
        <Lock size={16} /> {busy ? "Opening secure payment…" : needsState ? "Choose the delivery state to pay" : needsPrice ? "Delivery price needed" : `Pay ${amounts ? money(amounts.total, currency) : ""}`}
      </button>
      <p className="mt-2 text-center text-xs text-[var(--text-tertiary)]">Secure card, bank transfer or USSD payment by Paystack.</p>
    </main>
  );
}
