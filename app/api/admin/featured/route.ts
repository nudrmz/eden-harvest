import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/orders/adminAuth";
import { MAX_FEATURED } from "@/lib/data/featured";

export const dynamic = "force-dynamic";

/**
 * Admin: choose which listings appear as "Featured seller" on the home page.
 * GET  ?q=   current featured listings + active listings to pick from
 * POST { listingId, days }  feature a listing until now + days
 * DELETE { listingId }      stop featuring it
 */

type Row = Record<string, unknown>;

async function farmNames(admin: NonNullable<Awaited<ReturnType<typeof requireAdmin>>>["admin"], ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const { data } = await admin.from("seller_profiles").select("id, farm_name").in("id", ids);
  return new Map(((data ?? []) as Row[]).map((s) => [s.id as string, (s.farm_name as string) ?? "Farm"]));
}

function shape(rows: Row[], names: Map<string, string>) {
  return rows.map((r) => ({
    id: r.id as string,
    productName: (r.product_name as string) ?? "Listing",
    farmName: names.get(r.seller_id as string) ?? "Farm",
    photoUrl: (r.photo_url as string | null) ?? null,
    featuredUntil: (r.featured_until as string | null) ?? null
  }));
}

export async function GET(request: NextRequest) {
  const ctx = await requireAdmin();
  if (!ctx) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  const { admin } = ctx;
  const nowIso = new Date().toISOString();
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().replace(/[,()*%\\:"']/g, " ").trim();

  const featuredRes = await admin
    .from("listings")
    .select("id, product_name, seller_id, photo_url, featured_until")
    .eq("is_active", true)
    .eq("is_featured", true)
    .gt("featured_until", nowIso)
    .order("featured_until", { ascending: true });

  let listQuery = admin
    .from("listings")
    .select("id, product_name, seller_id, photo_url, featured_until, is_featured")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(q ? 60 : 30);

  let sellerFilterIds: string[] = [];
  if (q) {
    const { data: farms } = await admin.from("seller_profiles").select("id").ilike("farm_name", `%${q}%`).limit(50);
    sellerFilterIds = ((farms ?? []) as Row[]).map((f) => f.id as string);
    const ors = [`product_name.ilike."%${q}%"`];
    if (sellerFilterIds.length) ors.push(`seller_id.in.(${sellerFilterIds.join(",")})`);
    listQuery = listQuery.or(ors.join(","));
  }
  const listRes = await listQuery;

  if (featuredRes.error || listRes.error) {
    return NextResponse.json({ error: (featuredRes.error ?? listRes.error)?.message ?? "Could not load listings." }, { status: 500 });
  }
  const featuredRows = (featuredRes.data ?? []) as Row[];
  const listRows = (listRes.data ?? []) as Row[];
  const names = await farmNames(admin, [...new Set([...featuredRows, ...listRows].map((r) => r.seller_id as string))]);
  const featuredIds = new Set(featuredRows.map((r) => r.id as string));

  return NextResponse.json(
    {
      max: MAX_FEATURED,
      featured: shape(featuredRows, names),
      listings: shape(listRows.filter((r) => !featuredIds.has(r.id as string)), names)
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: Request) {
  const ctx = await requireAdmin();
  if (!ctx) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  const { admin } = ctx;
  const body = (await request.json().catch(() => ({}))) as { listingId?: string; days?: number };
  const days = Number(body.days);
  if (!body.listingId || !Number.isFinite(days) || days < 1 || days > 365) {
    return NextResponse.json({ error: "Choose a listing and a number of days (1–365)." }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const { data: current } = await admin
    .from("listings")
    .select("id")
    .eq("is_active", true)
    .eq("is_featured", true)
    .gt("featured_until", nowIso);
  const others = ((current ?? []) as Row[]).filter((r) => r.id !== body.listingId);
  if (others.length >= MAX_FEATURED) {
    return NextResponse.json(
      { error: `Only ${MAX_FEATURED} listings can be featured at once. Remove one first.` },
      { status: 409 }
    );
  }

  const until = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await admin
    .from("listings")
    .update({ is_featured: true, featured_until: until })
    .eq("id", body.listingId)
    .eq("is_active", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, featuredUntil: until });
}

export async function DELETE(request: Request) {
  const ctx = await requireAdmin();
  if (!ctx) return NextResponse.json({ error: "Admin access required." }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { listingId?: string };
  if (!body.listingId) return NextResponse.json({ error: "Missing listing." }, { status: 400 });
  const { error } = await ctx.admin
    .from("listings")
    .update({ is_featured: false, featured_until: null })
    .eq("id", body.listingId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
