import { useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import ConfirmActionModal from "../ConfirmActionModal";
import AdPreview from "./AdPreview";
import {
  ALLOWED_IMAGE_TYPES,
} from "./adsModel";
import {
  AD_LIMITS,
  MAX_IMAGE_BYTES,
  createAd,
  isoToManilaInput,
  manilaInputToIso,
  prepareAdImage,
  updateAd,
  uploadAdImage,
  type Ad,
  type AdActionType,
  type AdInput,
} from "./adsApi";

interface AdFormProps {
  token: string | null;
  ad: Ad | null;
  onCancel: () => void;
  onSaved: (ad: Ad) => void;
}

interface FormState {
  title: string;
  body: string;
  image_url: string;
  image_public_id: string;
  cta_label: string;
  badge: string;
  price_text: string;
  advertiser_name: string;
  advertiser_logo_url: string;
  action_type: AdActionType;
  plan: "basic" | "pro";
  url: string;
  recipe_id: string;
  is_active: boolean;
  starts_at: string;
  ends_at: string;
  priority: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isHttps = (value: string) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

const initialState = (ad: Ad | null): FormState => ({
  title: ad?.title ?? "",
  body: ad?.body ?? "",
  image_url: ad?.image_url ?? "",
  image_public_id: ad?.image_public_id ?? "",
  cta_label: ad?.cta_label ?? "Learn more",
  badge: ad?.badge ?? "",
  price_text: ad?.price_text ?? "",
  advertiser_name: ad?.advertiser_name ?? "HAIN",
  advertiser_logo_url: ad?.advertiser_logo_url ?? "",
  action_type: ad?.action_type ?? "plans",
  plan: ad?.action_type === "plans" && ad.action_value === "pro" ? "pro" : "basic",
  url: ad?.action_type === "url" ? ad.action_value : "",
  recipe_id: ad?.action_type === "recipe" ? ad.action_value : "",
  is_active: ad?.is_active ?? true,
  starts_at: isoToManilaInput(ad?.starts_at),
  ends_at: isoToManilaInput(ad?.ends_at),
  priority: String(ad?.priority ?? 0),
});

const optional = (value: string) => (value.trim() ? value.trim() : null);

const validate = (form: FormState): string | null => {
  if (!form.title.trim()) return "Title is required.";
  if (!form.image_url) return "Upload a photo for the ad.";
  if (form.advertiser_logo_url.trim() && !isHttps(form.advertiser_logo_url.trim()))
    return "Advertiser logo URL must start with https://.";
  if (form.action_type === "url" && !isHttps(form.url.trim())) return "Website link must be a valid https:// URL.";
  if (form.action_type === "recipe" && !UUID_RE.test(form.recipe_id.trim()))
    return "Recipe ID must be a valid UUID.";
  const priority = Number(form.priority);
  if (form.priority.trim() === "" || !Number.isInteger(priority) || priority < -100 || priority > 100)
    return "Priority must be a whole number from -100 to 100.";
  if (form.starts_at && form.ends_at && form.ends_at <= form.starts_at) return "End time must be after the start time.";
  return null;
};

const toInput = (form: FormState): AdInput => ({
  title: form.title.trim(),
  body: optional(form.body),
  image_url: form.image_url,
  image_public_id: optional(form.image_public_id),
  cta_label: form.cta_label.trim() || "Learn more",
  badge: optional(form.badge),
  price_text: optional(form.price_text),
  advertiser_name: form.advertiser_name.trim() || "HAIN",
  advertiser_logo_url: optional(form.advertiser_logo_url),
  action_type: form.action_type,
  action_value:
    form.action_type === "plans" ? form.plan : form.action_type === "url" ? form.url.trim() : form.recipe_id.trim(),
  is_active: form.is_active,
  starts_at: manilaInputToIso(form.starts_at),
  ends_at: manilaInputToIso(form.ends_at),
  priority: Number(form.priority),
});

const inputClass =
  "w-full rounded-[10px] border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#194132] focus:ring-2 focus:ring-[#194132]/20 disabled:bg-slate-50";

const Field = ({
  label,
  count,
  max,
  hint,
  children,
}: {
  label: string;
  count?: number;
  max?: number;
  hint?: string;
  children: ReactNode;
}) => (
  <label className="block">
    <span className="mb-1 flex items-baseline justify-between gap-2 text-sm font-semibold text-slate-700">
      {label}
      {max !== undefined && (
        <span className={`text-xs font-medium tabular-nums ${count === max ? "text-[#CD6C37]" : "text-slate-400"}`}>
          {count ?? 0}/{max}
        </span>
      )}
    </span>
    {children}
    {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
  </label>
);

const AdForm = ({ token, ad, onCancel, onSaved }: AdFormProps) => {
  const [form, setForm] = useState<FormState>(() => initialState(ad));
  const [confirmLive, setConfirmLive] = useState(false);
  const submitLock = useRef(false);
  const isActive = form.is_active;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const textField = (key: keyof typeof AD_LIMITS, label: string, hint?: string, multiline = false) => {
    const value = form[key];
    const common = {
      value,
      maxLength: AD_LIMITS[key],
      onChange: (e: { target: { value: string } }) => set(key, e.target.value),
      className: inputClass,
    };
    return (
      <Field label={label} count={value.length} max={AD_LIMITS[key]} hint={hint}>
        {multiline ? <textarea rows={3} {...common} /> : <input type="text" {...common} />}
      </Field>
    );
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadError("");
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setUploadError("Choose an image file (JPG, PNG, or WebP).");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError("Image must be 10 MB or smaller.");
      return;
    }
    setUploading(true);
    setProgress(0);
    try {
      const uploaded = await uploadAdImage(token, await prepareAdImage(file), setProgress);
      setForm((prev) => ({ ...prev, image_url: uploaded.url, image_public_id: uploaded.public_id }));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    if (!uploading) void handleFile(event.dataTransfer.files[0]);
  };

  const save = async () => {
    if (submitLock.current) return;
    submitLock.current = true;
    setConfirmLive(false);
    setError("");
    setSaving(true);
    try {
      const input = toInput({ ...form, is_active: isActive });
      const saved = ad ? await updateAd(token, ad.ad_id, input) : await createAd(token, input);
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the ad.");
    } finally {
      submitLock.current = false;
      setSaving(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (saving || uploading) return;
    const problem = validate(form);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    // Saving an ad as active can put it in front of users straight away.
    if (isActive && !ad?.is_active) {
      setConfirmLive(true);
      return;
    }
    void save();
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 text-base font-bold text-[#194132]">Photo</h2>
          <div
            role="button"
            tabIndex={0}
            onClick={() => !uploading && fileInput.current?.click()}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !uploading && fileInput.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed p-5 text-center transition-colors focus:outline-none focus:ring-2 focus:ring-[#194132]/30 sm:flex-row sm:text-left ${
              dragOver ? "border-[#CD6C37] bg-orange-50" : "border-slate-300 hover:border-[#194132]/50"
            }`}
          >
            {form.image_url ? (
              <img src={form.image_url} alt="Ad photo" className="h-24 w-24 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="material-icons grid h-24 w-24 shrink-0 place-items-center rounded-lg bg-slate-100 text-4xl text-slate-400">
                add_photo_alternate
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-800">
                {uploading ? "Uploading…" : form.image_url ? "Drop a new photo or click to replace" : "Drop a photo here or click to browse"}
              </p>
              <p className="mt-1 text-xs text-slate-500">JPG, PNG, or WebP up to 10 MB. Uploads right away.</p>
              {uploading && (
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-[#194132] transition-[width]" style={{ width: `${progress}%` }} />
                </div>
              )}
              {uploadError && <p className="mt-2 text-xs font-semibold text-red-600">{uploadError}</p>}
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-[#194132]">Content</h2>
          {textField("title", "Title *", "Headline, shown in up to 2 lines.")}
          {textField("body", "Body", "1–2 short sentences.", true)}
          <div className="grid gap-4 sm:grid-cols-3">
            {textField("cta_label", "Button text")}
            {textField("badge", "Badge", "e.g. PROMO, HAIN BASIC")}
            {textField("price_text", "Price text", "e.g. ₱99/mo")}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {textField("advertiser_name", "Advertiser name")}
            <Field label="Advertiser logo URL" hint="Optional https link. Leave empty to use the HAIN logo.">
              <input
                type="url"
                value={form.advertiser_logo_url}
                onChange={(e) => set("advertiser_logo_url", e.target.value)}
                placeholder="https://"
                className={inputClass}
              />
            </Field>
          </div>
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-[#194132]">When tapped</h2>
          <div className="inline-flex flex-wrap gap-1 rounded-[10px] bg-slate-100 p-1">
            {(
              [
                ["plans", "Subscriptions"],
                ["url", "Website"],
                ["recipe", "Recipe"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => set("action_type", value)}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                  form.action_type === value ? "bg-white text-[#194132] shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {form.action_type === "plans" && (
            <Field label="Plan" hint="Opens Subscriptions on this plan.">
              <select value={form.plan} onChange={(e) => set("plan", e.target.value as "basic" | "pro")} className={inputClass}>
                <option value="basic">Basic</option>
                <option value="pro">Pro</option>
              </select>
            </Field>
          )}
          {form.action_type === "url" && (
            <Field label="Website link" hint="Must be an https:// link.">
              <input type="url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://" className={inputClass} />
            </Field>
          )}
          {form.action_type === "recipe" && (
            <Field label="Recipe ID" hint="The recipe_id (UUID) of an existing recipe.">
              <input
                type="text"
                value={form.recipe_id}
                onChange={(e) => set("recipe_id", e.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
                className={`${inputClass} font-mono`}
              />
            </Field>
          )}
        </section>

        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-[#194132]">Schedule</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starts (Philippine time)" hint="Optional. Empty = starts immediately.">
              <input type="datetime-local" value={form.starts_at} onChange={(e) => set("starts_at", e.target.value)} className={inputClass} />
            </Field>
            <Field label="Ends (Philippine time)" hint="Optional. Empty = runs until deactivated.">
              <input
                type="datetime-local"
                value={form.ends_at}
                min={form.starts_at || undefined}
                onChange={(e) => set("ends_at", e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Priority" hint="−100 to 100. Higher shows first.">
              <input
                type="number"
                min={-100}
                max={100}
                step={1}
                value={form.priority}
                onChange={(e) => set("priority", e.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </Field>
            <div>
              <span className="mb-1 block text-sm font-semibold text-slate-700">Active</span>
              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                aria-label="Active"
                onClick={() => set("is_active", !form.is_active)}
                className="inline-flex items-center gap-3 rounded-[10px] py-2 text-sm font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className={`relative h-6 w-11 rounded-full transition-colors ${isActive ? "bg-[#194132]" : "bg-slate-300"}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${isActive ? "left-[22px]" : "left-0.5"}`} />
                </span>
                {isActive ? "Active" : "Inactive"}
              </button>
            </div>
          </div>
        </section>

        {error && (
          <p role="alert" className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-[10px] border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || uploading}
            className="rounded-[10px] bg-[#194132] px-5 py-2 text-sm font-bold text-white hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? "Saving…" : ad ? "Save changes" : "Create ad"}
          </button>
        </div>
      </div>

      <aside className="xl:sticky xl:top-0 xl:self-start">
        <p className="mb-3 text-sm font-semibold text-slate-600">Live preview</p>
        <AdPreview
          title={form.title}
          body={form.body}
          imageUrl={form.image_url}
          ctaLabel={form.cta_label}
          badge={form.badge}
          priceText={form.price_text}
          advertiserName={form.advertiser_name}
          advertiserLogoUrl={isHttps(form.advertiser_logo_url.trim()) ? form.advertiser_logo_url.trim() : ""}
        />
      </aside>

      <ConfirmActionModal
        open={confirmLive}
        title={ad ? "Activate ad?" : "Create active ad?"}
        message={`"${form.title.trim()}" can start showing to Freemium users in the newsfeed, according to its schedule.`}
        confirmLabel={ad ? "Save and activate" : "Create and activate"}
        loading={saving}
        onCancel={() => setConfirmLive(false)}
        onConfirm={() => void save()}
      />
    </form>
  );
};

export default AdForm;
