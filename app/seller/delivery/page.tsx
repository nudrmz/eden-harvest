"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Truck } from "lucide-react";
import { priceDelivery, type DeliveryRates } from "@/lib/delivery/rates";
import { money } from "@/lib/orders/format";

const field = "eden-field-input !px-4 !py-3 !text-base";
const label = "mb-1 block text-sm font-medium text-[var(--text-secondary)]";

interface ZoneForm {
  on: boolean;
  base: string;
  perKg: string;
}

function toZone(z: ZoneForm) {
  return z.on ? { base: Number(z.base) || 0, perKg: Number(z.perKg) || 0 } : null;
}

/** Farmer: how much delivery costs, by area and weight. */
export default function DeliverySettingsPage() {
  const [farmState, setFarmState] = useState<string | null>(null);
  const [same, setSame] = useState<ZoneForm>({ on: true, base: "", perKg: "" });
  const [other, setOther] = useState<ZoneForm>({ on: false, base: "", perKg: "" });
  const [includedKg, setIncludedKg] = useState("10");
  const [maxKg, setMaxKg] = useState("");
  const [hasRates, setHasRates] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/seller/delivery", { cache: "no-store" });
        const body = (await res.json()) as { farmState?: string | null; rates?: DeliveryRates | null; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Couldn't load your delivery settings.");
        setFarmState(body.farmState ?? null);
        const r = body.rates;
        if (r) {
          setHasRates(true);
          setIncludedKg(String(r.includedKg));
          setMaxKg(r.maxKg ? String(r.maxKg) : "");
          setSame(r.sameState ? { on: true, base: String(r.sameState.base), perKg: String(r.sameState.perKg) } : { on: false, base: "", perKg: "" });
          setOther(r.otherStates ? { on: true, base: String(r.otherStates.base), perKg: String(r.otherStates.perKg) } : { on: false, base: "", perKg: "" });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't load your delivery settings.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const draft: DeliveryRates = useMemo(
    () => ({
      includedKg: Number(includedKg) || 0,
      sameState: toZone(same),
      otherStates: toZone(other),
      maxKg: Number(maxKg) > 0 ? Number(maxKg) : null
    }),
    [includedKg, same, other, maxKg]
  );

  const examples = [5, 25, 100].map((kg) => ({
    kg,
    same: priceDelivery(draft, farmState ?? "x", farmState ?? "x", kg),
    other: priceDelivery(draft, farmState ?? "x", "another state", kg)
  }));

  async function save() {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/seller/delivery", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, maxKg: maxKg || null })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Couldn't save.");
      setHasRates(true);
      setMessage("Saved. Buyers now see delivery prices worked out from these rates.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  function zoneEditor(title: string, hint: string, z: ZoneForm, set: (z: ZoneForm) => void) {
    return (
      <section className="glass-card space-y-3 p-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={z.on}
            onChange={(e) => set({ ...z, on: e.target.checked })}
            className="mt-1 h-4 w-4 accent-[#1D9E75]"
          />
          <span>
            <span className="block font-semibold">{title}</span>
            <span className="text-xs text-[var(--text-tertiary)]">{z.on ? hint : "Buyers there will ask you for a price before they pay."}</span>
          </span>
        </label>
        {z.on ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Base fee (₦)</label>
              <input inputMode="decimal" value={z.base} onChange={(e) => set({ ...z, base: e.target.value })} placeholder="e.g. 2500" className={field} />
            </div>
            <div>
              <label className={label}>Each extra kg (₦)</label>
              <input inputMode="decimal" value={z.perKg} onChange={(e) => set({ ...z, perKg: e.target.value })} placeholder="e.g. 100" className={field} />
            </div>
          </div>
        ) : null}
      </section>
    );
  }

  const show = (p: ReturnType<typeof priceDelivery>) => (p.mode === "fixed" ? money(p.fee, "NGN") : "On request");

  return (
    <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 pb-16 pt-6 text-[var(--text-primary)]">
      <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
        <ArrowLeft size={16} /> Dashboard
      </Link>
      <h1 className="mt-4 flex items-center gap-2 font-heading text-2xl font-bold">
        <Truck size={22} className="text-eden-gold" /> Delivery prices
      </h1>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Set what delivery costs and the app works it out for each order from the buyer&apos;s state and the parcel&apos;s
        weight. For anything it can&apos;t price, the buyer asks you for a delivery price before paying (see Delivery
        requests).
      </p>

      {loading ? <p className="mt-6 text-sm text-[var(--text-secondary)]">Loading…</p> : null}
      {error ? <p className="mt-4 rounded-xl border border-[#F0959540] bg-[#F0959518] p-3 text-sm text-[#F09595]">{error}</p> : null}

      {!loading ? (
        <div className="mt-5 space-y-4">
          {zoneEditor(
            `Buyers in ${farmState ?? "your state"}`,
            "Your price for deliveries within your own state.",
            same,
            setSame
          )}
          {zoneEditor("Buyers in other states", "Your price for deliveries anywhere else in Nigeria.", other, setOther)}

          <section className="glass-card grid grid-cols-2 gap-3 p-4">
            <div>
              <label className={label}>Base fee covers up to (kg)</label>
              <input inputMode="decimal" value={includedKg} onChange={(e) => setIncludedKg(e.target.value)} className={field} />
            </div>
            <div>
              <label className={label}>
                Price on request over (kg) <span className="font-normal">(optional)</span>
              </label>
              <input inputMode="decimal" value={maxKg} onChange={(e) => setMaxKg(e.target.value)} placeholder="No limit" className={field} />
            </div>
          </section>

          <section className="glass-card p-4 text-sm">
            <p className="mb-2 font-semibold">What buyers would pay</p>
            <div className="grid grid-cols-3 gap-y-1.5 text-xs">
              <span className="text-[var(--text-tertiary)]">Parcel</span>
              <span className="text-[var(--text-tertiary)]">Same state</span>
              <span className="text-[var(--text-tertiary)]">Other states</span>
              {examples.map((e) => (
                <div key={e.kg} className="contents">
                  <span>{e.kg} kg</span>
                  <span>{show(e.same)}</span>
                  <span>{show(e.other)}</span>
                </div>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-[var(--text-tertiary)]">
              Weight comes from your listing&apos;s unit, e.g. &ldquo;bag (50 kg)&rdquo;. Items sold by the piece or tuber
              without a size are priced on request.
            </p>
          </section>

          {message ? <p className="rounded-xl border border-[#1D9E7560] bg-[#1D9E7518] p-3 text-sm text-[#5DCAA5]">{message}</p> : null}
          <button
            type="button"
            onClick={() => void save()}
            disabled={busy}
            className="w-full rounded-xl bg-[#1D9E75] py-3.5 font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Saving…" : hasRates ? "Save changes" : "Save delivery prices"}
          </button>
          {!hasRates ? (
            <p className="text-center text-xs text-[var(--text-tertiary)]">
              Until you save, buyers pay the flat delivery fee on each listing.
            </p>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
