"use client";

import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FarmLogoAvatar } from "@/components/ui/FarmLogoAvatar";
import { NotificationBell } from "@/components/layout/NotificationBell";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { InstallAppPrompt } from "@/components/layout/InstallAppPrompt";
import { useAuth } from "@/lib/supabase/hooks";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { useTheme } from "@/components/layout/ThemeProvider";
import { ListingCard } from "@/components/ui/ListingCard";
import { categoryChips } from "@/lib/mockData";
import type { BuyerLocation } from "@/lib/data/exchange-rates";
import type {
  FeaturedListingDisplay,
  HomeStatsDisplay,
  ListingDisplay,
  VerifiedSellerCard
} from "@/lib/types/listing";

interface HomePageClientProps {
  listings: ListingDisplay[];
  featured: FeaturedListingDisplay[];
  stats: HomeStatsDisplay;
  topVerifiedSellers: VerifiedSellerCard[];
  location: BuyerLocation;
  /** Just came from deleting an account: show a one-off confirmation. */
  accountDeleted?: boolean;
}

export default function HomePageClient({
  listings,
  featured,
  stats,
  topVerifiedSellers,
  location,
  accountDeleted = false
}: HomePageClientProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const showSignIn = !authLoading && !isAuthenticated;
  const showGreeting = !authLoading && isAuthenticated && Boolean(user?.full_name);
  const [activeCategory, setActiveCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const hasListings = listings.length > 0;
  const featuredList = featured ?? [];
  const featuredRef = useRef<HTMLDivElement>(null);
  const [featuredIndex, setFeaturedIndex] = useState(0);

  function showFeatured(index: number) {
    const row = featuredRef.current;
    const card = row?.children[index] as HTMLElement | undefined;
    if (!row || !card) return;
    row.scrollTo({ left: card.offsetLeft - row.offsetLeft - 16, behavior: "smooth" });
  }

  function onFeaturedScroll() {
    const row = featuredRef.current;
    if (!row || featuredList.length < 2) return;
    const max = row.scrollWidth - row.clientWidth;
    setFeaturedIndex(max > 0 && row.scrollLeft > max / 2 ? 1 : 0);
  }
  const [showDeletedNotice, setShowDeletedNotice] = useState(accountDeleted);

  function goToBrowseSearch(term?: string) {
    const q = (term ?? searchQuery).trim();
    if (q) {
      router.push(`/browse?q=${encodeURIComponent(q)}`);
    } else {
      router.push("/browse");
    }
  }

  const timeGreeting = (() => {
    const hour = new Date().getHours();
    if (hour <= 11) return "Good morning";
    if (hour <= 17) return "Good afternoon";
    return "Good evening";
  })();

  const greetingLine =
    showGreeting && user?.full_name
      ? `${timeGreeting}, ${user.full_name.split(" ")[0] ?? user.full_name}`
      : null;

  return (
    <main className="app-shell mx-auto min-h-screen w-full max-w-md overflow-x-hidden pb-24 no-scrollbar">
      {showDeletedNotice ? (
        <div
          role="status"
          className="fixed inset-x-4 top-4 z-[80] mx-auto flex max-w-md items-start justify-between gap-3 rounded-xl border border-[#1D9E75]/50 bg-[var(--app-bg)] px-4 py-3 text-sm text-[var(--text-primary)] shadow-lg"
        >
          <span>Your account and all its data have been deleted. Sorry to see you go.</span>
          <button
            type="button"
            onClick={() => {
              setShowDeletedNotice(false);
              router.replace("/");
            }}
            className="shrink-0 text-xs font-semibold text-[#1D9E75]"
          >
            OK
          </button>
        </div>
      ) : null}
      <section className="hero-photo relative h-[340px] overflow-hidden rounded-b-[24px] border-b border-[var(--card-border)]">
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/images/hero-farmers.png')" }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/40 to-black/70" />

        <div className="relative flex h-full flex-col px-4 pb-6 pt-4">
          <div className="flex items-start gap-2">
            <FarmLogoAvatar size={72} variant="hero" priority className="mt-0.5" />

            {showGreeting && greetingLine ? (
              <div className="min-w-0 flex-1 pt-3 text-center">
                <p
                  className="font-heading text-sm font-semibold"
                  style={{
                    color: "#ffffff",
                    textShadow: "0 1px 4px rgba(0,0,0,0.5)"
                  }}
                >
                  {greetingLine}
                </p>
              </div>
            ) : (
              <div className="min-w-0 flex-1" aria-hidden />
            )}

            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <div className="flex items-center gap-2">
                <ThemeToggle />
                <NotificationBell variant="hero" />
              </div>
              {showSignIn ? (
                <button
                  type="button"
                  onClick={() => router.push("/login")}
                  className={`inline-block rounded-[20px] ${theme === "dark" ? "text-white" : ""}`}
                  style={
                    theme === "light"
                      ? {
                          background: "rgba(255,255,255,0.95)",
                          color: "#1D9E75",
                          fontWeight: 600,
                          border: "none",
                          padding: "6px 16px",
                          borderRadius: "20px",
                          fontSize: "calc(13px * var(--fs))"
                        }
                      : {
                          background: "rgba(255,255,255,0.15)",
                          border: "0.5px solid rgba(255,255,255,0.3)",
                          fontSize: "calc(12px * var(--fs-small))",
                          padding: "5px 12px"
                        }
                  }
                >
                  Sign in
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-auto">
            <p
              className="eden-hero-eyebrow"
              style={{ color: "rgba(255,255,255,0.92)", textShadow: "0 1px 4px rgba(0,0,0,0.5)" }}
            >
              Africa&apos;s finest, delivered worldwide
            </p>
            <h1
              className="eden-hero-headline mt-2"
              style={{ color: "#ffffff", textShadow: "0 2px 8px rgba(0,0,0,0.6)" }}
            >
              Source fresh
              <br />
              African produce
            </h1>
            <div className="mt-4 grid grid-cols-3 gap-2">
              <div
                className={`rounded-xl backdrop-blur-sm ${theme === "dark" ? "glass-card" : "border border-white/50 bg-white/80"}`}
                style={{ padding: "6px 10px" }}
              >
                <p
                  className={`leading-none ${theme === "dark" ? "text-white/65" : "text-[#444441]"}`}
                  style={{ fontSize: "calc(10px * var(--fs-small))" }}
                >
                  Active sellers
                </p>
                <p
                  className={`leading-tight ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}
                  style={{ fontSize: "calc(16px * var(--fs))", fontWeight: 600 }}
                >
                  {stats.activeSellers}
                </p>
              </div>
              <div
                className={`rounded-xl backdrop-blur-sm ${theme === "dark" ? "glass-card" : "border border-white/50 bg-white/80"}`}
                style={{ padding: "6px 10px" }}
              >
                <p
                  className={`leading-none ${theme === "dark" ? "text-white/65" : "text-[#444441]"}`}
                  style={{ fontSize: "calc(10px * var(--fs-small))" }}
                >
                  Products
                </p>
                <p
                  className={`leading-tight ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}
                  style={{ fontSize: "calc(16px * var(--fs))", fontWeight: 600 }}
                >
                  {stats.products}
                </p>
              </div>
              <Link
                href={location.signedIn ? "/settings" : "/register"}
                title={
                  location.signedIn
                    ? `${location.countryName} — change your country in Settings`
                    : `${location.countryName} — prices are shown in your local currency`
                }
                className={`block min-w-0 rounded-xl backdrop-blur-sm transition active:scale-95 ${theme === "dark" ? "glass-card" : "border border-white/50 bg-white/80"}`}
                style={{ padding: "6px 10px" }}
              >
                <p
                  className={`leading-none ${theme === "dark" ? "text-white/65" : "text-[#444441]"}`}
                  style={{ fontSize: "calc(10px * var(--fs-small))" }}
                >
                  Your location
                </p>
                <p
                  className={`truncate leading-tight ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}
                  style={{ fontSize: "calc(14px * var(--fs))", fontWeight: 600 }}
                >
                  {location.shortName}
                </p>
                <p
                  className={`leading-tight ${theme === "dark" ? "text-white/65" : "text-[#444441]"}`}
                  style={{ fontSize: "calc(11px * var(--fs-small))", fontWeight: 500 }}
                >
                  {location.currency} {location.symbol !== location.currency ? location.symbol : ""}
                  {location.signedIn ? " · change" : ""}
                </p>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="relative z-20 -mt-5 px-4">
        <form
          className="glass-card themed-search flex items-center gap-2 rounded-[16px] px-3 py-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            goToBrowseSearch();
          }}
        >
          <button
            type="submit"
            aria-label="Search"
            className="shrink-0 text-[var(--text-tertiary)]"
          >
            <Search size={16} />
          </button>
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[#9C9C95] focus:outline-none"
            placeholder="Search crayfish, ogiri, palm oil..."
          />
          <button
            type="button"
            onClick={() => router.push("/browse?filters=open")}
            className="flex shrink-0 items-center gap-1 rounded-xl bg-eden-primary px-3 py-1.5 text-xs font-medium text-white"
          >
            <SlidersHorizontal size={14} />
            Filter
          </button>
        </form>
      </div>

      <InstallAppPrompt />

      <section className="mt-4 px-4">
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
          {categoryChips.map((chip) => {
            const isActive = activeCategory === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setActiveCategory(chip);
                  if (chip === "All") {
                    router.push("/browse");
                  } else {
                    router.push(`/browse?category=${encodeURIComponent(chip)}`);
                  }
                }}
                className={`eden-category-chip whitespace-nowrap rounded-full border px-3 py-1.5 transition ${
                  isActive
                    ? "border-eden-primary bg-eden-primary text-white"
                    : "border-[#F0EDE6] bg-[#F0EDE6] text-[#444441]"
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>
      </section>

      {featuredList.length ? (
        <section className="relative px-4 pt-4">
          <div
            ref={featuredRef}
            onScroll={onFeaturedScroll}
            className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4"
          >
            {featuredList.map((featured) => (
              <div
                key={featured.listingId}
                className={`relative h-[180px] flex-none snap-start overflow-hidden rounded-2xl border border-white/10 ${
                  featuredList.length > 1 ? "w-[86%]" : "w-full"
                }`}
              >
                <div className="absolute inset-0 bg-gradient-to-br from-[#1f3f2d] via-[#142c20] to-[#0b140c]" />
                {featured.photoUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={featured.photoUrl}
                      alt={featured.productName}
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-black/10" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                  </>
                ) : (
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_80%_15%,rgba(245,196,66,0.25),transparent_40%)]" />
                )}
                <div className="relative flex h-full flex-col p-4">
                  <span
                    className="w-fit rounded-full bg-[#F5C4422A] px-2 py-1 text-[length:calc(10px*var(--fs-small))] font-semibold uppercase tracking-wide text-eden-gold"
                    style={{ textShadow: "0 1px 3px rgba(0,0,0,0.45)" }}
                  >
                    {featured.tag}
                  </span>
                  <h2
                    className="mt-2 text-lg font-semibold"
                    style={{ color: "#ffffff", textShadow: "0 2px 8px rgba(0,0,0,0.55)" }}
                  >
                    {featured.productName}
                  </h2>
                  <p
                    className="text-xs"
                    style={{ color: "rgba(255,255,255,0.9)", textShadow: "0 1px 4px rgba(0,0,0,0.45)" }}
                  >
                    {featured.farmName} - {featured.flag} {featured.country}
                  </p>
                  <div className="mt-2 flex items-end justify-between">
                    <div>
                      <p
                        className="text-lg font-semibold text-eden-gold"
                        style={{ textShadow: "0 1px 5px rgba(0,0,0,0.45)" }}
                      >
                        {featured.buyerPrice}
                      </p>
                      <p
                        className="text-xs"
                        style={{ color: "rgba(255,255,255,0.82)", textShadow: "0 1px 3px rgba(0,0,0,0.4)" }}
                      >
                        {featured.sellerPrice}
                      </p>
                      <div className="mt-2 flex gap-1">
                        {featured.seasonalMonths.map((month, idx) => (
                          <span
                            key={idx}
                            className={`h-1.5 w-4 rounded-full ${month ? "bg-eden-gold" : "bg-white/15"}`}
                          />
                        ))}
                      </div>
                    </div>
                    <Link
                      href={`/listing/${featured.listingId}`}
                      className="rounded-xl border border-[#2faf7e99] bg-[#25D36622] px-3 py-2 text-xs font-medium text-[#6BE79E]"
                      style={{ textShadow: "0 1px 3px rgba(0,0,0,0.35)" }}
                    >
                      View listing
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
          {featuredList.length > 1 ? (
            <>
              {featuredIndex > 0 ? (
                <button
                  type="button"
                  aria-label="Previous featured listing"
                  onClick={() => showFeatured(0)}
                  className="absolute left-2 top-[calc(1rem+90px)] hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur [@media(hover:hover)]:flex"
                >
                  <ChevronLeft size={18} />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Next featured listing"
                  onClick={() => showFeatured(1)}
                  className="absolute right-2 top-[calc(1rem+90px)] hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur [@media(hover:hover)]:flex"
                >
                  <ChevronRight size={18} />
                </button>
              )}
              <div className="mt-2 flex justify-center gap-1.5">
                {featuredList.map((item, idx) => (
                  <button
                    key={item.listingId}
                    type="button"
                    aria-label={`Show featured listing ${idx + 1}`}
                    onClick={() => showFeatured(idx)}
                    className={`h-1.5 rounded-full transition-all ${
                      featuredIndex === idx ? "w-4 bg-eden-gold" : "w-1.5 bg-[var(--text-tertiary)] opacity-50"
                    }`}
                  />
                ))}
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      <section className="px-4 pt-5">
        <div className="mb-3 flex items-center justify-between">
          <h3 className={`eden-section-title ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}>
            In stock now
          </h3>
          {hasListings ? (
            <Link href="/browse" className={`text-xs ${theme === "dark" ? "text-white/70" : "text-[#444441]"}`}>
              See all
            </Link>
          ) : null}
        </div>

        {hasListings ? (
          <div className="grid grid-cols-2 gap-3">
            {listings.map((listing) => (
              <ListingCard key={listing.id} listing={listing} showSeasonBar />
            ))}
          </div>
        ) : (
          <div className="glass-card flex flex-col items-center px-6 py-10 text-center">
            <FarmLogoAvatar size={80} priority />
            {stats.products > 0 ? (
              <>
                <p
                  className={`mt-5 font-heading text-base font-semibold ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}
                >
                  Listings are loading slowly
                </p>
                <p className={`mt-2 text-sm ${theme === "dark" ? "text-white/65" : "text-[#444441]"}`}>
                  We found {stats.products} product{stats.products === 1 ? "" : "s"} in the database.
                  Open Browse to see them, or refresh this page.
                </p>
                <Link
                  href="/browse"
                  className="mt-6 w-full max-w-xs rounded-xl bg-[#1D9E75] py-3 text-center text-sm font-semibold text-white shadow-[0_10px_28px_rgba(29,158,117,0.38)]"
                >
                  Open browse
                </Link>
              </>
            ) : (
              <>
                <p
                  className={`mt-5 font-heading text-base font-semibold ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}
                >
                  Be the first to list your produce on Eden Harvest
                </p>
                <p className={`mt-2 text-sm ${theme === "dark" ? "text-white/65" : "text-[#444441]"}`}>
                  No listings yet. Check back soon or browse our verified sellers.
                </p>
                <Link
                  href="/onboarding"
                  className="mt-6 w-full max-w-xs rounded-xl bg-[#1D9E75] py-3 text-center text-sm font-semibold text-white shadow-[0_10px_28px_rgba(29,158,117,0.38)]"
                >
                  List your produce
                </Link>
              </>
            )}
          </div>
        )}
      </section>

      <section className="px-4 pt-5">
        <div className="glass-card p-3.5">
          <h3 className={`eden-section-title ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}>
            Platform trust scores
          </h3>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div
              className={`rounded-xl border p-2 text-center ${theme === "dark" ? "border-white/10 bg-[#0b160b]" : "border-[#1D9E75] bg-[#1D9E75]"}`}
            >
              <p className={`text-lg font-semibold ${theme === "dark" ? "text-eden-gold" : "text-white"}`}>4.8</p>
              <p className={`text-[length:calc(10px*var(--fs-small))] ${theme === "dark" ? "text-eden-gold" : "text-white"}`}>★★★★★</p>
              <p className={`text-[length:calc(9px*var(--fs-small))] ${theme === "dark" ? "text-white/55" : "text-white/90"}`}>Avg seller score</p>
            </div>
            <div
              className={`rounded-xl border p-2 text-center ${theme === "dark" ? "border-white/10 bg-[#0b160b]" : "border-[#1D9E75] bg-[#1D9E75]"}`}
            >
              <p className={`text-lg font-semibold ${theme === "dark" ? "text-eden-gold" : "text-white"}`}>4.6</p>
              <p className={`text-[length:calc(10px*var(--fs-small))] ${theme === "dark" ? "text-eden-gold" : "text-white"}`}>★★★★☆</p>
              <p className={`text-[length:calc(9px*var(--fs-small))] ${theme === "dark" ? "text-white/55" : "text-white/90"}`}>Avg buyer score</p>
            </div>
            <div
              className={`rounded-xl border p-2 text-center ${theme === "dark" ? "border-white/10 bg-[#0b160b]" : "border-[#1D9E75] bg-[#1D9E75]"}`}
            >
              <p className={`text-lg font-semibold ${theme === "dark" ? "text-[#5DCAA5]" : "text-white"}`}>96%</p>
              <p className={`text-[length:calc(10px*var(--fs-small))] ${theme === "dark" ? "text-white/60" : "text-white"}`}>Completed</p>
              <p className={`text-[length:calc(9px*var(--fs-small))] ${theme === "dark" ? "text-white/55" : "text-white/90"}`}>Deals completed</p>
            </div>
          </div>
        </div>
      </section>

      {topVerifiedSellers.length > 0 ? (
        <section className="px-4 pb-6 pt-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className={`eden-section-title ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}>
              Top verified sellers
            </h3>
            <Link href="/browse" className={`text-xs ${theme === "dark" ? "text-white/70" : "text-[#444441]"}`}>
              View map
            </Link>
          </div>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {topVerifiedSellers.map((seller) => (
              <Link
                key={seller.id}
                href={`/seller/${seller.id}`}
                className={`min-w-[170px] rounded-2xl p-3 ${theme === "dark" ? "glass-card" : "border border-[rgba(0,0,0,0.08)] bg-white shadow-sm"}`}
              >
                <div className="flex items-center gap-2">
                  <div
                    className="relative flex h-10 w-10 items-center justify-center rounded-full border text-sm font-semibold"
                    style={{ borderColor: seller.borderColor }}
                  >
                    {seller.initials}
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#5DCAA5]" />
                  </div>
                  <div>
                    <p className={`text-sm font-semibold ${theme === "dark" ? "text-white" : "text-[#1A1A18]"}`}>
                      {seller.farmName}
                    </p>
                    <p className={`text-[length:calc(10px*var(--fs-small))] ${theme === "dark" ? "text-white/60" : "text-[#6B6B66]"}`}>
                      {seller.countryState}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-xs text-eden-gold">★ {seller.rating.toFixed(1)}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <MobileBottomNav active="home" />
    </main>
  );
}
