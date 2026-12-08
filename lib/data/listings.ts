import { MAX_FEATURED } from "@/lib/data/featured";
import { createClient } from "@/lib/supabase/server";
import { rotateListings } from "@/lib/data/shuffle";
import { COUNTRY_COORDINATES } from "@/lib/data/country-coordinates";
import {
  convertCurrency,
  formatMoney,
  getBuyerCurrency,
  getBuyerLocation,
  getCurrencySymbol,
  getExchangeRates
} from "@/lib/data/exchange-rates";
import type {
  CountrySellerCluster,
  FeaturedListingDisplay,
  HomeStatsDisplay,
  ListingDisplay,
  StockStatus,
  VerifiedSellerCard
} from "@/lib/types/listing";
import { getInitials } from "@/lib/utils/helpers";
import { minOrderLabel, priceUnitLabel } from "@/lib/listings/units";

interface RawCountry {
  id: string;
  name: string;
  code: string;
  flag_emoji: string;
  currency_code: string;
  currency_symbol: string;
}

interface RawSellerProfile {
  id: string;
  farm_name: string;
  state_region: string;
  is_verified: boolean;
  average_rating: number | string;
  african_countries: RawCountry | RawCountry[] | null;
}

interface RawListingRow {
  id: string;
  seller_id: string;
  product_name: string;
  category: string;
  price_local: number | string;
  price_currency_code: string;
  unit: string;
  min_order_quantity: number | string;
  min_order_unit: string;
  photo_url: string | null;
  stock_status: StockStatus;
  seasonal_months: number[] | null;
  is_featured: boolean;
  featured_until: string | null;
  created_at: string;
  seller_profiles: RawSellerProfile | RawSellerProfile[] | null;
}

export interface BrowseListingsParams {
  search?: string;
  countryId?: string;
  /** Seller's state / region (case-insensitive exact match). */
  state?: string;
  category?: string;
  verifiedOnly?: boolean;
  sortBy?: "discover" | "newest" | "highest_rated" | "most_enquired" | "price_low_high" | "price_high_low";
  maxPriceGbp?: number;
  minOrder?: number;
  /** Page size (default 20). */
  limit?: number;
  /** How many matching listings to skip, for "load more". */
  offset?: number;
}

export interface BrowseListingsPage {
  listings: ListingDisplay[];
  /** All listings matching the filters, across every page. */
  total: number;
  hasMore: boolean;
}

/**
 * Upper bound on listings considered for one browse query. Filters like
 * state, price and minimum order run after the database query, so we load
 * every match (up to this) and page through the filtered result.
 */
const BROWSE_MAX_LISTINGS = 500;

const ACCENT_PALETTES = [
  ["#1f3f2d", "#142c20"],
  ["#2d4a28", "#1a3318"],
  ["#3d5a34", "#243820"],
  ["#1a4038", "#0f2820"],
  ["#4a3728", "#2d2218"],
  ["#283848", "#182430"]
];

function normalizeSeasonalMonths(months: number[] | null | undefined): number[] {
  const bar = Array(12).fill(0);
  if (!months?.length) return bar;
  if (months.length === 12 && months.every((m) => m === 0 || m === 1)) {
    return months;
  }
  for (const month of months) {
    if (month >= 1 && month <= 12) bar[month - 1] = 1;
  }
  return bar;
}

function accentForId(id: string): [string, string] {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash + id.charCodeAt(i)) % ACCENT_PALETTES.length;
  }
  return ACCENT_PALETTES[hash] as [string, string];
}

function unwrapRelation<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function mapListingRow(
  row: RawListingRow,
  buyerCurrency: string,
  rates: Record<string, number>
): ListingDisplay | null {
  const seller = unwrapRelation(row.seller_profiles);
  if (!seller) return null;
  const country = unwrapRelation(seller.african_countries);
  if (!country) return null;

  const priceLocal = Number(row.price_local);
  const buyerPriceValue = convertCurrency(
    priceLocal,
    row.price_currency_code,
    buyerCurrency,
    rates
  );
  const buyerSymbol = getCurrencySymbol(buyerCurrency);
  // Label the seller's price with the currency it was actually entered in. Using
  // the farm country's symbol mislabelled e.g. a USD price as "CFA20".
  const sellerSymbol = getCurrencySymbol(row.price_currency_code);
  const [accentFrom, accentTo] = accentForId(row.id);

  return {
    id: row.id,
    sellerId: seller.id,
    productName: row.product_name,
    farmName: seller.farm_name,
    category: row.category,
    countryName: country.name,
    stateRegion: seller.state_region,
    country: `${seller.state_region}, ${country.name}`,
    flag: country.flag_emoji,
    buyerPrice: `${formatMoney(buyerPriceValue, buyerCurrency, buyerSymbol)}/${priceUnitLabel(row.unit)}`,
    buyerPriceValue,
    // Shown only when it differs from the buyer's currency (otherwise it repeats the price).
    sellerPrice:
      row.price_currency_code === buyerCurrency
        ? ""
        : `Seller's price: ${formatMoney(priceLocal, row.price_currency_code, sellerSymbol)}/${priceUnitLabel(row.unit)}`,
    sellerCurrencyCode: row.price_currency_code,
    sellerPriceValue: priceLocal,
    minOrder: `Min order: ${minOrderLabel(row.min_order_quantity, row.unit)}`,
    minOrderValue: Number(row.min_order_quantity),
    stockStatus: row.stock_status,
    rating: Number(seller.average_rating) || 0,
    verifiedSeller: seller.is_verified,
    seasonalMonths: normalizeSeasonalMonths(row.seasonal_months),
    createdAt: row.created_at,
    photoUrl: row.photo_url,
    accentFrom,
    accentTo
  };
}

function toFeatured(listing: ListingDisplay): FeaturedListingDisplay {
  return {
    tag: "Featured seller",
    productName: listing.productName,
    farmName: listing.farmName,
    country: listing.country,
    flag: listing.flag,
    buyerPrice: listing.buyerPrice,
    sellerPrice: listing.sellerPrice,
    seasonalMonths: listing.seasonalMonths,
    sellerId: listing.sellerId ?? listing.id,
    listingId: listing.id,
    photoUrl: listing.photoUrl ?? null
  };
}

/** Fetch listings then attach seller + country in app code (more reliable than nested !inner). */
async function fetchRawListings(options: {
  limit?: number;
  featuredOnly?: boolean;
  search?: string;
  countryId?: string;
  category?: string;
  verifiedOnly?: boolean;
  sortBy?: BrowseListingsParams["sortBy"];
}): Promise<RawListingRow[]> {
  const supabase = await createClient();
  const fetchLimit = Math.max((options.limit ?? 20) * 4, 40);

  let query = supabase
    .from("listings")
    .select(
      `
      id,
      seller_id,
      product_name,
      category,
      price_local,
      price_currency_code,
      unit,
      min_order_quantity,
      min_order_unit,
      photo_url,
      stock_status,
      seasonal_months,
      is_featured,
      featured_until,
      created_at
    `
    )
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(fetchLimit);

  if (options.featuredOnly) {
    query = query.eq("is_featured", true).gt("featured_until", new Date().toISOString());
  }

  if (options.search?.trim()) {
    // Strip characters that have meaning inside a PostgREST or() filter.
    const term = options.search.trim().replace(/[,()*%\\:"']/g, " ").replace(/\s+/g, " ").trim();
    if (term) {
      const like = `%${term}%`;
      // Quoted so dots or spaces in the term can't be read as filter syntax.
      const quoted = `"${like}"`;
      // Match the farm name, region or country too, as the search box promises.
      const { data: countries } = await supabase
        .from("african_countries")
        .select("id")
        .ilike("name", like);
      const countryIds = (countries ?? []).map((c) => c.id as string);
      const sellerFilters = [`farm_name.ilike.${quoted}`, `state_region.ilike.${quoted}`];
      if (countryIds.length) sellerFilters.push(`african_country_id.in.(${countryIds.join(",")})`);
      const { data: sellers } = await supabase
        .from("seller_profiles")
        .select("id, user_id")
        .or(sellerFilters.join(","));
      // Listings may store either the profile id or (older rows) the auth user id.
      const sellerIds = (sellers ?? []).flatMap((s) => [s.id as string, s.user_id as string]).filter(Boolean);

      const listingFilters = [
        `product_name.ilike.${quoted}`,
        `category.ilike.${quoted}`,
        `description.ilike.${quoted}`
      ];
      if (sellerIds.length) listingFilters.push(`seller_id.in.(${sellerIds.join(",")})`);
      query = query.or(listingFilters.join(","));
    }
  }

  if (options.category && options.category !== "All") {
    query = query.eq("category", options.category);
  }

  const { data: listingData, error: listingError } = await query;
  if (listingError) {
    console.error("listings fetch error:", listingError.message);
    return [];
  }

  const listings = listingData ?? [];
  if (!listings.length) return [];

  const sellerIds = [...new Set(listings.map((row) => row.seller_id as string))];
  const { data: sellersData, error: sellersError } = await supabase
    .from("seller_profiles")
    .select(
      `
      id,
      farm_name,
      state_region,
      is_verified,
      average_rating,
      african_country_id
    `
    )
    .in("id", sellerIds);

  if (sellersError) {
    console.error("seller_profiles fetch error:", sellersError.message);
    return [];
  }

  let sellers = sellersData ?? [];

  // Repair older rows where seller_id was wrongly stored as auth user_id.
  const foundSellerIds = new Set(sellers.map((s) => s.id as string));
  const missingSellerIds = sellerIds.filter((id) => !foundSellerIds.has(id));
  if (missingSellerIds.length) {
    const { data: byUserId } = await supabase
      .from("seller_profiles")
      .select(
        `
        id,
        user_id,
        farm_name,
        state_region,
        is_verified,
        average_rating,
        african_country_id
      `
      )
      .in("user_id", missingSellerIds);

    if (byUserId?.length) {
      sellers = [...sellers, ...byUserId];
    }
  }

  const countryIds = [
    ...new Set(sellers.map((s) => s.african_country_id as string).filter(Boolean))
  ];

  let countries: RawCountry[] = [];
  if (countryIds.length) {
    const { data: countriesData, error: countriesError } = await supabase
      .from("african_countries")
      .select("id, name, code, flag_emoji, currency_code, currency_symbol")
      .in("id", countryIds);

    if (countriesError) {
      console.error("african_countries fetch error:", countriesError.message);
    } else {
      countries = (countriesData ?? []) as RawCountry[];
    }
  }

  const countryById = new Map(countries.map((c) => [c.id, c]));
  const sellerById = new Map<string, RawSellerProfile>();
  const sellerByUserId = new Map<string, RawSellerProfile>();

  for (const seller of sellers) {
    const country = countryById.get(seller.african_country_id as string) ?? null;
    const profile: RawSellerProfile = {
      id: seller.id as string,
      farm_name: seller.farm_name as string,
      state_region: seller.state_region as string,
      is_verified: Boolean(seller.is_verified),
      average_rating: seller.average_rating as number | string,
      african_countries: country
    };
    sellerById.set(seller.id as string, profile);
    if ("user_id" in seller && seller.user_id) {
      sellerByUserId.set(seller.user_id as string, profile);
    }
  }

  let rows: RawListingRow[] = listings
    .map((listing) => {
      const sellerId = listing.seller_id as string;
      const seller = sellerById.get(sellerId) ?? sellerByUserId.get(sellerId) ?? null;
      if (!seller || !unwrapRelation(seller.african_countries)) return null;
      return {
        ...(listing as Omit<RawListingRow, "seller_profiles">),
        seller_id: seller.id,
        seller_profiles: seller
      } as RawListingRow;
    })
    .filter((row): row is RawListingRow => row !== null);

  if (options.countryId) {
    rows = rows.filter((row) => {
      const seller = unwrapRelation(row.seller_profiles);
      const country = unwrapRelation(seller?.african_countries);
      return country?.id === options.countryId;
    });
  }

  if (options.verifiedOnly) {
    rows = rows.filter((row) => {
      const seller = unwrapRelation(row.seller_profiles);
      return Boolean(seller?.is_verified);
    });
  }

  if (options.sortBy === "highest_rated") {
    rows.sort((a, b) => {
      const ratingA = Number(unwrapRelation(a.seller_profiles)?.average_rating) || 0;
      const ratingB = Number(unwrapRelation(b.seller_profiles)?.average_rating) || 0;
      return ratingB - ratingA;
    });
  } else {
    rows.sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }

  if (options.limit) {
    rows = rows.slice(0, options.limit);
  }

  return rows;
}

function mapRows(
  rows: RawListingRow[],
  currency: string,
  rates: Record<string, number>
): ListingDisplay[] {
  return rows
    .map((row) => mapListingRow(row, currency, rates))
    .filter((listing): listing is ListingDisplay => listing !== null);
}

export async function fetchListingsForBrowse(
  params: BrowseListingsParams,
  buyerCurrency?: string
): Promise<BrowseListingsPage> {
  const currency = buyerCurrency ?? (await getBuyerCurrency());
  const rates = await getExchangeRates();

  const rows = await fetchRawListings({
    search: params.search,
    countryId: params.countryId,
    category: params.category,
    verifiedOnly: params.verifiedOnly,
    sortBy: params.sortBy === "highest_rated" ? "highest_rated" : "newest",
    limit: BROWSE_MAX_LISTINGS
  });

  let listings = mapRows(rows, currency, rates);

  if (params.state?.trim()) {
    const state = params.state.trim().toLowerCase();
    listings = listings.filter((listing) => listing.stateRegion?.trim().toLowerCase() === state);
  }

  if (params.maxPriceGbp !== undefined && params.maxPriceGbp < 50) {
    listings = listings.filter(
      (listing) =>
        convertCurrency(listing.buyerPriceValue, currency, "GBP", rates) <= params.maxPriceGbp!
    );
  }

  if (params.minOrder !== undefined && params.minOrder > 1) {
    listings = listings.filter((listing) => listing.minOrderValue >= params.minOrder!);
  }

  if (!params.sortBy || params.sortBy === "discover") {
    listings = rotateListings(listings);
  } else if (params.sortBy === "price_low_high") {
    listings.sort((a, b) => a.buyerPriceValue - b.buyerPriceValue);
  } else if (params.sortBy === "price_high_low") {
    listings.sort((a, b) => b.buyerPriceValue - a.buyerPriceValue);
  }

  const pageSize = Math.min(Math.max(params.limit ?? 20, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);
  return {
    listings: listings.slice(offset, offset + pageSize),
    total: listings.length,
    hasMore: offset + pageSize < listings.length
  };
}

export async function fetchHomeListings(limit = 8): Promise<ListingDisplay[]> {
  const buyerCurrency = await getBuyerCurrency();
  const rates = await getExchangeRates();
  const rows = await fetchRawListings({ limit });
  return mapRows(rows, buyerCurrency, rates);
}

export async function fetchFeaturedListing(): Promise<FeaturedListingDisplay | null> {
  const buyerCurrency = await getBuyerCurrency();
  const rates = await getExchangeRates();

  let rows = await fetchRawListings({ featuredOnly: true, limit: 1 });
  if (!rows.length) {
    rows = await fetchRawListings({ limit: 1 });
  }
  if (!rows.length) return null;

  const listing = mapListingRow(rows[0], buyerCurrency, rates);
  return listing ? toFeatured(listing) : null;
}

export async function fetchHomeStats(): Promise<HomeStatsDisplay> {
  const supabase = await createClient();

  // A plain count would include listings whose seller no longer exists, which
  // the grid drops, so the headline number would exceed what is on screen.
  // listings.seller_id has no foreign key on the remote database, so this has
  // to be intersected here rather than by an inner join; once
  // 20261007020000_listings_seller_fk.sql is applied this can go back to a
  // head-only count.
  const [sellersResult, { data: sellerRows }, { data: activeListings }] =
    await Promise.all([
      supabase.from("seller_profiles").select("id", { count: "exact", head: true }),
      supabase.from("seller_profiles").select("id, user_id"),
      supabase.from("listings").select("seller_id").eq("is_active", true)
    ]);

  // Mirrors how fetchRawListings resolves a seller, including its fallback for
  // rows that stored the auth id, so the count tracks what the grid shows.
  const resolvable = new Set<string>();
  for (const row of sellerRows ?? []) {
    resolvable.add(row.id as string);
    if (row.user_id) resolvable.add(row.user_id as string);
  }

  const products = (activeListings ?? []).filter((row) =>
    resolvable.has(row.seller_id as string)
  ).length;

  return {
    activeSellers: sellersResult.count ?? 0,
    products
  };
}

export async function fetchTopVerifiedSellers(limit = 5): Promise<VerifiedSellerCard[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seller_profiles")
    .select(
      `
      id,
      farm_name,
      state_region,
      average_rating,
      african_country_id
    `
    )
    .eq("is_verified", true)
    .order("average_rating", { ascending: false })
    .limit(limit);

  if (error || !data?.length) return [];

  const countryIds = [
    ...new Set(data.map((row) => row.african_country_id as string).filter(Boolean))
  ];
  const { data: countriesData } = await supabase
    .from("african_countries")
    .select("id, name, flag_emoji")
    .in("id", countryIds);
  const countryById = new Map(
    (countriesData ?? []).map((c) => [c.id as string, c] as const)
  );

  const borderColors = ["#1D9E75", "#F5C442", "#5DCAA5", "#FAC775", "#9FE1CB"];

  return data
    .map((row, index) => {
      const country = countryById.get(row.african_country_id as string);
      if (!country) return null;
      return {
        id: row.id as string,
        initials: getInitials(row.farm_name as string),
        farmName: row.farm_name as string,
        countryState: `${country.flag_emoji} ${country.name}, ${row.state_region}`,
        rating: Number(row.average_rating) || 0,
        borderColor: borderColors[index % borderColors.length]
      };
    })
    .filter((seller): seller is VerifiedSellerCard => seller !== null);
}

export async function fetchCountrySellerClusters(): Promise<CountrySellerCluster[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seller_profiles")
    .select("id, african_country_id")
    .eq("is_verified", true);

  if (error || !data) return [];

  const countryIds = [
    ...new Set(data.map((row) => row.african_country_id as string).filter(Boolean))
  ];
  if (!countryIds.length) return [];

  const { data: countriesData } = await supabase
    .from("african_countries")
    .select("id, name, code, flag_emoji")
    .in("id", countryIds);

  const countryById = new Map(
    (countriesData ?? []).map((c) => [c.id as string, c] as const)
  );

  const counts = new Map<
    string,
    { countryCode: string; countryName: string; flag: string; sellers: number }
  >();

  for (const row of data) {
    const country = countryById.get(row.african_country_id as string);
    if (!country) continue;
    const existing = counts.get(country.code as string);
    if (existing) {
      existing.sellers += 1;
    } else {
      counts.set(country.code as string, {
        countryCode: country.code as string,
        countryName: country.name as string,
        flag: country.flag_emoji as string,
        sellers: 1
      });
    }
  }

  return Array.from(counts.values())
    .map((cluster) => {
      const coords = COUNTRY_COORDINATES[cluster.countryCode];
      if (!coords) return null;
      return {
        ...cluster,
        lat: coords.lat,
        lng: coords.lng
      };
    })
    .filter((cluster): cluster is CountrySellerCluster => cluster !== null);
}

export async function resolveCountryIdByName(countryName: string): Promise<string | null> {
  if (!countryName) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("african_countries")
    .select("id")
    .eq("name", countryName)
    .maybeSingle();
  return data?.id ?? null;
}

export async function fetchHomePageData() {
  const [location, rates, stats, topVerifiedSellers] = await Promise.all([
    getBuyerLocation(),
    getExchangeRates(),
    fetchHomeStats(),
    fetchTopVerifiedSellers(5)
  ]);

  const buyerCurrency = location.currency;
  // A rotating mix (changes every few hours) rather than always the newest 8.
  const recentRows = await fetchRawListings({ limit: 120 });
  const rotated = rotateListings(mapRows(recentRows, buyerCurrency, rates));
  const listings = rotated.slice(0, 8);

  // Up to MAX_FEATURED listings an admin chose (Admin → Featured listings).
  // Any empty spot is filled from the rotation, skipping the 8 cards shown below.
  const chosenRows = await fetchRawListings({ featuredOnly: true, limit: MAX_FEATURED });
  const chosen = mapRows(chosenRows, buyerCurrency, rates).slice(0, MAX_FEATURED);
  const taken = new Set(chosen.map((l) => l.id));
  const shown = new Set(listings.map((l) => l.id));
  const fillers = [...rotated.slice(8), ...rotated].filter((l) => {
    if (taken.has(l.id) || (rotated.length > 8 && shown.has(l.id))) return false;
    taken.add(l.id);
    return true;
  });
  const featured = [...chosen, ...fillers].slice(0, MAX_FEATURED).map(toFeatured);

  return { listings, featured, stats, topVerifiedSellers, location };
}

export async function fetchAfricanCountriesForBrowse() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("african_countries")
    .select("id, name, code, flag_emoji")
    .order("name");
  return data ?? [];
}
