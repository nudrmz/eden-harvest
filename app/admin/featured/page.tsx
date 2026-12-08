"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Search, Star, X } from "lucide-react";
import { useAuth } from "@/lib/supabase/hooks";

interface Item {
  id: string;
  productName: string;
  farmName: string;
  photoUrl: string | null;
  featuredUntil: string | null;
}

const DURATIONS = [7, 14, 30];

function Thumb({ url }: { url: string | null }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-12 w-12 flex-none rounded-lg object-cover" />
  ) : (
    <div className="h-12 w-12 flex-none rounded-lg bg-white/5" />
  );
}

function untilText(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const days = Math.max(0, Math.ceil((d.getTime() - Date.now()) / 86_400_000));
  return `until ${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} (${days} day${days === 1 ? "" : "s"} left)`;
}

export default function AdminFeaturedPage() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [featured, setFeatured] = useState<Item[]>([]);
  const [listings, setListings] = useState<Item[]>([]);
  const [max, setMax] = useState(2);
  const [query, setQuery] = useState("");
  const [days, setDays] = useState(7);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (q = "") => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/featured${q ? `?q=${encodeURIComponent(q)}` : ""}`);
      const payload = (await res.json()) as { featured?: Item[]; listings?: Item[]; max?: number; error?: string };
      if (!res.ok) {
        setError(payload.error ?? "Could not load listings.");
        return;
      }
      setFeatured(payload.featured ?? []);
      setListings(payload.listings ?? []);
      if (payload.max) setMax(payload.max);
    } catch {
      setError("Could not load listings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && isAuthenticated) void load();
  }, [authLoading, isAuthenticated, load]);

  async function feature(item: Item) {
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/featured", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId: item.id, days })
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(payload.error ?? "Could not feature this listing.");
        return;
      }
      setNotice(`${item.productName} is now featured for ${days} days.`);
      await load(query);
    } finally {
      setBusyId(null);
    }
  }

  async function unfeature(item: Item) {
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/featured", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ listingId: item.id })
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(payload.error ?? "Could not remove it.");
        return;
      }
      setNotice(`${item.productName} is no longer featured.`);
      await load(query);
    } finally {
      setBusyId(null);
    }
  }

  if (authLoading) {
    return (
      <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 py-8">
        <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
      </main>
    );
  }

  if (!isAuthenticated || !user) {
    return (
      <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 py-8">
        <p className="text-sm text-[var(--text-secondary)]">Sign in with an admin account.</p>
        <Link
          href="/login?redirect=/admin/featured"
          className="mt-4 inline-flex rounded-xl bg-[#1D9E75] px-4 py-2.5 text-sm font-semibold text-white"
        >
          Log in
        </Link>
      </main>
    );
  }

  const full = featured.length >= max;

  return (
    <main className="app-shell mx-auto min-h-screen w-full max-w-md px-4 pb-10 pt-6">
      <div className="flex items-center gap-3">
        <Link href="/profile" aria-label="Back" className="text-[var(--text-tertiary)]">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <h1 className="font-heading text-xl font-semibold text-[var(--text-primary)]">Featured listings</h1>
          <p className="text-xs text-[var(--text-tertiary)]">
            Choose up to {max} listings for the top of the home page.
          </p>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-4 rounded-xl border border-[#F0959540] bg-[#F0959518] px-3 py-2.5 text-sm text-[#F09595]">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-4 rounded-xl border border-[#1D9E7560] bg-[#1D9E7518] px-3 py-2.5 text-sm text-[#5DCAA5]">
          {notice}
        </p>
      ) : null}

      <section className="mt-5">
        <p className="mb-2 px-1 text-[length:calc(11px*var(--fs-small))] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
          Featured now ({featured.length}/{max})
        </p>
        <div className="space-y-2">
          {featured.length === 0 ? (
            <p className="glass-card px-4 py-3 text-sm text-[var(--text-secondary)]">
              Nothing chosen. The home page fills the spots automatically from the rotating listings.
            </p>
          ) : (
            featured.map((item) => (
              <div key={item.id} className="glass-card flex items-center gap-3 px-3 py-2.5">
                <Thumb url={item.photoUrl} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{item.productName}</p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">{item.farmName}</p>
                  <p className="text-xs text-eden-gold">{untilText(item.featuredUntil)}</p>
                </div>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => void unfeature(item)}
                  className="flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] disabled:opacity-50"
                >
                  <X size={13} /> Remove
                </button>
              </div>
            ))
          )}
          {featured.length > 0 && featured.length < max ? (
            <p className="px-1 text-xs text-[var(--text-tertiary)]">
              The empty spot is filled automatically from the rotating listings.
            </p>
          ) : null}
        </div>
      </section>

      <section className="mt-6">
        <p className="mb-2 px-1 text-[length:calc(11px*var(--fs-small))] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
          Add a listing
        </p>
        <div className="glass-card space-y-3 px-3 py-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load(query);
            }}
            className="flex gap-2"
          >
            <div className="flex flex-1 items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3">
              <Search size={15} className="text-[var(--text-tertiary)]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search product or farm"
                className="w-full bg-transparent py-2 text-sm text-[var(--text-primary)] outline-none"
              />
            </div>
            <button type="submit" className="rounded-lg bg-[#1D9E75] px-3 text-sm font-semibold text-white">
              Search
            </button>
          </form>
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            Feature for
            {DURATIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-full border px-2.5 py-1 ${
                  days === d ? "border-eden-gold bg-[#F5C4422A] text-eden-gold" : "border-white/15"
                }`}
              >
                {d} days
              </button>
            ))}
          </div>
          {full ? (
            <p className="text-xs text-[#FAC775]">
              Both spots are taken. Remove one above to feature a different listing.
            </p>
          ) : null}
        </div>

        <div className="mt-2 space-y-2">
          {loading ? (
            <p className="px-1 text-sm text-[var(--text-secondary)]">Loading listings…</p>
          ) : listings.length === 0 ? (
            <p className="px-1 text-sm text-[var(--text-secondary)]">No active listings found.</p>
          ) : (
            listings.map((item) => (
              <div key={item.id} className="glass-card flex items-center gap-3 px-3 py-2.5">
                <Thumb url={item.photoUrl} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{item.productName}</p>
                  <p className="truncate text-xs text-[var(--text-secondary)]">{item.farmName}</p>
                </div>
                <button
                  type="button"
                  disabled={full || busyId === item.id}
                  onClick={() => void feature(item)}
                  className="flex items-center gap-1 rounded-lg border border-[#F5C44266] bg-[#F5C4421A] px-2.5 py-1.5 text-xs font-semibold text-eden-gold disabled:opacity-40"
                >
                  <Star size={13} /> Feature
                </button>
              </div>
            ))
          )}
        </div>
      </section>
    </main>
  );
}
