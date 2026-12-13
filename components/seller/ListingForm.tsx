"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import type { StockStatus } from "@/lib/types/listing";
import { uploadPhoto } from "@/lib/storage/photos";
import {
  LISTING_UNITS as UNIT_OPTIONS,
  SIZE_MEASURES,
  composeUnit,
  pluralise,
  unitNeedsSize,
  type SizeMeasure
} from "@/lib/listings/units";

export const LISTING_CATEGORIES = [
  "Dried goods",
  "Grains",
  "Spices",
  "Seafood",
  "Oils",
  "Fresh produce",
  "Livestock",
  "Beverages",
  "Nuts & Seeds",
  "Roots & Tubers"
];

export const LISTING_UNITS = UNIT_OPTIONS;

/** Offered alongside the seller's own country currency. */
export const LISTING_CURRENCIES = ["USD", "GBP", "EUR"];

export const STOCK_OPTIONS: { value: StockStatus; label: string; hint: string }[] = [
  { value: "in_season", label: "In season", hint: "Available now" },
  { value: "bulk_available", label: "Bulk available", hint: "Large quantities ready" },
  { value: "low_stock", label: "Low stock", hint: "Only a little left" },
  { value: "out_of_stock", label: "Out of stock", hint: "Buyers can still see it" },
  { value: "new_listing", label: "New listing", hint: "Just added" }
];

export interface ListingFormValues {
  product_name: string;
  category: string;
  price_local: string;
  price_currency_code: string;
  /** The unit itself ("bag"); its size is kept separately below. */
  unit: string;
  /** How much is in one unit, e.g. "50" (optional, containers only). */
  unit_size: string;
  unit_size_measure: SizeMeasure;
  min_order_quantity: string;
  min_order_unit: string;
  description: string;
  stock_status: StockStatus;
  /** Delivery charge per order, in the listing's currency ("0" = free / included). */
  delivery_fee: string;
  delivery_note: string;
}

/** What the page saves: form fields parsed for the listings table. */
export interface ListingSavePayload {
  product_name: string;
  category: string;
  price_local: number;
  price_currency_code: string;
  unit: string;
  min_order_quantity: number;
  min_order_unit: string;
  description: string | null;
  stock_status: StockStatus;
  photo_url: string | null;
  delivery_fee: number;
  delivery_note: string | null;
}

export const EMPTY_LISTING: ListingFormValues = {
  product_name: "",
  category: "",
  price_local: "",
  price_currency_code: "USD",
  unit: "kg",
  unit_size: "",
  unit_size_measure: "kg",
  min_order_quantity: "",
  min_order_unit: "kg",
  description: "",
  stock_status: "in_season",
  delivery_fee: "",
  delivery_note: ""
};

// Theme-aware (CSS variables), so text stays readable in both light and dark mode.
const field = "eden-field-input !px-4 !py-3 !text-base";
const label = "mb-1 block text-sm font-medium text-[var(--text-secondary)]";

interface Props {
  initial: ListingFormValues;
  initialPhotoUrl?: string | null;
  submitLabel: string;
  /** Return an error message to show, or null on success. */
  onSave: (payload: ListingSavePayload) => Promise<string | null>;
  /** Extra content under the submit button (e.g. hide/show listing). */
  footer?: React.ReactNode;
  /** The seller's country currency (e.g. XOF, RWF) — listed first. */
  sellerCurrency?: string | null;
}

export function ListingForm({
  initial,
  initialPhotoUrl = null,
  submitLabel,
  onSave,
  footer,
  sellerCurrency = null
}: Props) {
  const [form, setForm] = useState<ListingFormValues>(initial);
  const [loading, setLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState("Saving...");
  const [error, setError] = useState("");

  // existingPhoto: the saved URL (cleared when the seller removes it).
  const [existingPhoto, setExistingPhoto] = useState<string | null>(initialPhotoUrl);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  // Keeps the uploaded URL so a retry after a save error doesn't re-upload.
  const [uploadedPhoto, setUploadedPhoto] = useState<{ file: File; url: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!photoFile) {
      setFilePreview(null);
      return;
    }
    const url = URL.createObjectURL(photoFile);
    setFilePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  const photoPreview = filePreview ?? existingPhoto;

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const onPhotoPick = (files: FileList | null) => {
    const file = files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file || !file.type.startsWith("image/")) return;
    setPhotoFile(file);
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setExistingPhoto(null);
  };

  const handleSubmit = async () => {
    if (!form.product_name.trim() || !form.category || !form.price_local) {
      setError("Please fill in produce name, category and price.");
      return;
    }
    const price = parseFloat(form.price_local);
    if (!Number.isFinite(price) || price <= 0) {
      setError("Please enter a price above zero.");
      return;
    }

    setLoading(true);
    setError("");

    let photoUrl = existingPhoto;
    if (photoFile) {
      if (uploadedPhoto?.file === photoFile) {
        photoUrl = uploadedPhoto.url;
      } else {
        setLoadingLabel("Uploading photo...");
        const { url, error: uploadError } = await uploadPhoto(photoFile, "listing");
        setLoadingLabel("Saving...");
        if (uploadError || !url) {
          setError(uploadError ?? "Could not upload your photo.");
          setLoading(false);
          return;
        }
        photoUrl = url;
        setUploadedPhoto({ file: photoFile, url });
      }
    }

    const minOrder = parseFloat(form.min_order_quantity);
    const sizeAmount = parseFloat(form.unit_size);
    const saveError = await onSave({
      product_name: form.product_name.trim(),
      category: form.category,
      price_local: price,
      price_currency_code: form.price_currency_code,
      // Saved as "bag (50 kg)" when the seller gives a size (see lib/listings/units).
      unit: composeUnit(
        form.unit,
        Number.isFinite(sizeAmount) && sizeAmount > 0
          ? { amount: sizeAmount, measure: form.unit_size_measure }
          : null
      ),
      min_order_quantity: Number.isFinite(minOrder) && minOrder > 0 ? minOrder : 1,
      // The minimum is always counted in the price unit ("2 bags").
      min_order_unit: form.unit,
      description: form.description.trim() || null,
      stock_status: form.stock_status,
      photo_url: photoUrl,
      delivery_fee: Math.max(parseFloat(form.delivery_fee) || 0, 0),
      delivery_note: form.delivery_note.trim() || null
    });

    if (saveError) {
      setError(saveError);
      setLoading(false);
    }
  };

  return (
    <>
      {error ? (
        <div className="mb-4 rounded-xl border border-[#E5484D55] bg-[#E5484D18] px-4 py-3 text-sm text-[#E5484D]">
          <p>{error}</p>
        </div>
      ) : null}

      <div className="space-y-4">
        <div>
          <label className={label}>Photo</label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => onPhotoPick(e.target.files)}
          />
          <div className="relative">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[160px] w-full flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border border-dashed border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-6 transition hover:border-[#1D9E75]/60"
            >
              {photoPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photoPreview}
                  alt="Produce preview"
                  className="max-h-48 w-full rounded-lg object-cover"
                />
              ) : (
                <>
                  <Camera className="text-[var(--text-tertiary)]" size={28} />
                  <span className="text-sm font-medium text-[var(--text-primary)]">Add a produce photo</span>
                  <span className="text-xs text-[var(--text-tertiary)]">
                    Optional · JPG, PNG or WebP · listings with photos get more enquiries
                  </span>
                </>
              )}
            </button>
            {photoPreview ? (
              <button
                type="button"
                onClick={removePhoto}
                aria-label="Remove photo"
                className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/60 text-[#ffffff] hover:bg-black/80"
              >
                <X size={14} strokeWidth={2.5} />
              </button>
            ) : null}
          </div>
          {photoPreview ? (
            <p className="mt-1.5 text-xs text-[var(--text-tertiary)]">Tap the photo to change it.</p>
          ) : null}
        </div>

        <div>
          <label className={label}>Produce name</label>
          <input
            name="product_name"
            value={form.product_name}
            onChange={handleChange}
            placeholder="e.g. Crayfish, Palm oil, Ogiri"
            className={field}
          />
        </div>

        <div>
          <label className={label}>Category</label>
          <select name="category" value={form.category} onChange={handleChange} className={field}>
            <option value="">Select category</option>
            {LISTING_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex gap-3">
          <div className="flex-1">
            <label className={label}>Price</label>
            <input
              name="price_local"
              value={form.price_local}
              onChange={handleChange}
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              className={field}
            />
          </div>
          <div>
            <label className={label}>Currency</label>
            <select
              name="price_currency_code"
              value={form.price_currency_code}
              onChange={handleChange}
              className="eden-field-input !w-auto !px-4 !py-3 !text-base"
            >
              {/* Seller's own currency first; keep a saved currency selectable when editing. */}
              {[
                ...new Set(
                  [sellerCurrency, form.price_currency_code, ...LISTING_CURRENCIES].filter(
                    (c): c is string => Boolean(c)
                  )
                )
              ].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex gap-3">
          <div className="flex-1">
            <label className={label}>Unit</label>
            <select name="unit" value={form.unit} onChange={handleChange} className={field}>
              {[...new Set([...LISTING_UNITS, form.unit])].map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label className={label}>Min order ({pluralise(form.unit, 2)})</label>
            <input
              name="min_order_quantity"
              value={form.min_order_quantity}
              onChange={handleChange}
              type="number"
              min="0"
              placeholder="1"
              className={field}
            />
          </div>
        </div>

        {unitNeedsSize(form.unit) ? (
          <div>
            <label className={label}>
              How much is in one {form.unit}? <span className="font-normal">(optional)</span>
            </label>
            {/* Grid, not flex: .eden-field-input sets width:100%, which made the
                number box collapse next to the unit picker. */}
            <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
              <input
                name="unit_size"
                value={form.unit_size}
                onChange={handleChange}
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="e.g. 50"
                className={`${field} !w-full`}
                aria-label={`Amount in one ${form.unit}`}
              />
              <select
                name="unit_size_measure"
                value={form.unit_size_measure}
                onChange={handleChange}
                className={`${field} !w-full`}
                aria-label="Measured in"
              >
                {SIZE_MEASURES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <p className="mt-1 text-xs text-[var(--text-tertiary)]">
              Helps buyers compare prices and lets the app work out delivery by weight. Shown as &ldquo;/{form.unit}
              {form.unit_size ? ` (${form.unit_size} ${form.unit_size_measure})` : " (50 kg)"}&rdquo;.
            </p>
          </div>
        ) : null}

        <div>
          <label className={label}>
            Delivery fee per order ({form.price_currency_code}) <span className="font-normal">(optional)</span>
          </label>
          <input
            name="delivery_fee"
            value={form.delivery_fee}
            onChange={handleChange}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            placeholder="0 = free or included in price"
            className={field}
          />
          <input
            name="delivery_note"
            value={form.delivery_note}
            onChange={handleChange}
            maxLength={160}
            placeholder="Where you deliver and how long it takes, e.g. Lagos 2–3 days, other states 4–5 days"
            className={`${field} mt-2`}
          />
          <p className="mt-1 text-xs text-[var(--text-tertiary)]">
            You arrange delivery. Once you set{" "}
            <Link href="/seller/delivery" className="font-semibold text-eden-gold underline">
              delivery prices
            </Link>{" "}
            by state and weight, those are used instead of this flat fee.
          </p>
        </div>

        <div>
          <label className={label}>Description</label>
          <textarea
            name="description"
            value={form.description}
            onChange={handleChange}
            placeholder="Describe your produce — quality, origin, how it's processed..."
            rows={3}
            className={`${field} resize-none`}
          />
        </div>

        <div>
          <label className={label}>Stock</label>
          <div className="grid grid-cols-2 gap-2">
            {STOCK_OPTIONS.map((opt) => {
              const active = form.stock_status === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setForm({ ...form, stock_status: opt.value })}
                  aria-pressed={active}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-[#1D9E75] bg-[#1D9E75]/15 ring-1 ring-[#1D9E75]"
                      : "border-[var(--card-border)] bg-[var(--card-bg)] hover:border-[#1D9E75]/50"
                  }`}
                >
                  <span className="block text-sm font-semibold text-[var(--text-primary)]">{opt.label}</span>
                  <span className="block text-[length:calc(11px*var(--fs-small))] text-[var(--text-secondary)]">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => void handleSubmit()}
        disabled={loading}
        className="mt-8 w-full rounded-2xl bg-[#1D9E75] py-4 font-semibold text-[#ffffff] shadow-[0_10px_28px_rgba(29,158,117,0.3)] transition hover:brightness-110 disabled:opacity-50"
      >
        {loading ? loadingLabel : submitLabel}
      </button>

      {footer}
    </>
  );
}
