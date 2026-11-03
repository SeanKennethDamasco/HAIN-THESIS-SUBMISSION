import {
  buildAdsQuery,
  normalizeCapabilities,
  type AdSort,
  type AdStatus,
  type AdStatusFilter,
} from "./adsModel";

export type { AdStatus, AdStatusFilter } from "./adsModel";

// Ads go through the admin server (/api/ads). The browser only ever sends its own admin
// session token; images are uploaded through the authenticated server endpoint.
const ADS_API_URL = `${(import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "")}/api/ads`;

export type AdActionType = "plans" | "url" | "recipe";

export interface AdInput {
  title: string;
  body: string | null;
  image_url: string;
  image_public_id: string | null;
  cta_label: string;
  badge: string | null;
  price_text: string | null;
  advertiser_name: string;
  advertiser_logo_url: string | null;
  action_type: AdActionType;
  action_value: string;
  is_active: boolean;
  starts_at: string | null;
  ends_at: string | null;
  priority: number;
}

export interface Ad extends AdInput {
  image_url: string;
  archived_at?: string | null;
  ad_id: string;
  status: AdStatus;
  ctr: number | string | null;
  impressions?: number | string | null;
  clicks?: number | string | null;
  created_at?: string;
  updated_at?: string;
}

export interface UploadedImage {
  url: string;
  public_id: string;
  width: number;
  height: number;
}

export const AD_LIMITS = {
  title: 60,
  body: 160,
  cta_label: 24,
  badge: 20,
  price_text: 20,
  advertiser_name: 40,
} as const;

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
// The dashboard reaches the API through Vercel, whose request bodies are
// capped (about 4.5 MB), so larger photos are shrunk in the browser first.
const UPLOAD_TARGET_BYTES = 3.5 * 1024 * 1024;
const UPLOAD_MAX_DIMENSION = 2000;

const authHeaders = (token: string | null, json = false): Record<string, string> => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  ...(json ? { "Content-Type": "application/json" } : {}),
});

const errorFromResponse = async (res: Response) => {
  const data = await res.json().catch(() => null);
  const message = data?.error ?? data?.message;
  if (res.status === 413) return new Error("Image must be 10 MB or smaller.");
  if (message) return new Error(String(message));
  if (res.status === 401) return new Error("Your session expired. Please sign in again.");
  if (res.status === 403) return new Error("You are not authorized to manage ads.");
  if (res.status === 404) return new Error("Ad not found. It may have been deleted.");
  return new Error(`Request failed (${res.status}).`);
};

const request = async <T>(token: string | null, path: string, init: RequestInit = {}): Promise<T> => {
  const res = await fetch(`${ADS_API_URL}${path}`, {
    ...init,
    headers: { ...authHeaders(token, Boolean(init.body)), ...(init.headers as Record<string, string>) },
  });
  if (!res.ok) throw await errorFromResponse(res);
  return res.json() as Promise<T>;
};

export const listAds = (
  token: string | null,
  query: { status: AdStatusFilter; search: string; sort: AdSort; page: number },
) =>
  request<{ ads?: Ad[]; pagination?: { total?: number } }>(token, `?${buildAdsQuery(query)}`)
    .then((data) => ({ ads: data.ads ?? [], pagination: data.pagination }));

export const getAdCapabilities = (token: string | null) =>
  request<unknown>(token, "/capabilities").then(normalizeCapabilities);

export const archiveAd = (token: string | null, adId: string) =>
  request<{ ad: Ad }>(token, `/${encodeURIComponent(adId)}/archive`, { method: "POST" }).then((d) => d.ad);

export const unarchiveAd = (token: string | null, adId: string) =>
  request<{ ad: Ad }>(token, `/${encodeURIComponent(adId)}/unarchive`, { method: "POST" }).then((d) => d.ad);

export const createAd = (token: string | null, input: AdInput) =>
  request<{ ad: Ad }>(token, "", { method: "POST", body: JSON.stringify(input) }).then((d) => d.ad);

export const updateAd = (token: string | null, adId: string, input: Partial<AdInput>) =>
  request<{ ad: Ad }>(token, `/${encodeURIComponent(adId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  }).then((d) => d.ad);

export const deleteAd = (token: string | null, adId: string) =>
  request<{ deleted: unknown }>(token, `/${encodeURIComponent(adId)}`, { method: "DELETE" });

const loadImage = (file: File) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image could not be read. Try a JPG, PNG, or WebP."));
    };
    image.src = url;
  });

// Shrinks large photos to a JPEG under the upload target. The backend resizes
// ad photos to 1200px anyway, so this costs no visible quality.
export const prepareAdImage = async (file: File): Promise<File> => {
  if (file.size <= UPLOAD_TARGET_BYTES) return file;

  const image = await loadImage(file);
  const scale = Math.min(1, UPLOAD_MAX_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.naturalWidth * scale);
  canvas.height = Math.round(image.naturalHeight * scale);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);

  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size <= UPLOAD_TARGET_BYTES) {
      return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
    }
  }
  throw new Error("This photo is too large to upload. Try a smaller image.");
};

// XHR instead of fetch so the form can show upload progress.
export const uploadAdImage = (
  token: string | null,
  file: File,
  onProgress: (percent: number) => void,
): Promise<UploadedImage> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${ADS_API_URL}/image`);
    Object.entries(authHeaders(token)).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let data: { error?: string; message?: string } & Partial<UploadedImage> = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON response */
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.url) {
        resolve(data as UploadedImage);
      } else {
        reject(new Error(
          xhr.status === 413
            ? "Image must be 10 MB or smaller."
            : data.error || data.message || `Upload failed (${xhr.status}).`,
        ));
      }
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });

// Philippine time is UTC+8 year-round (no DST), so conversions are a fixed offset.
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

export const isoToManilaInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  return new Date(time + MANILA_OFFSET_MS).toISOString().slice(0, 16);
};

export const manilaInputToIso = (value: string) =>
  value ? new Date(`${value}:00+08:00`).toISOString() : null;

export const formatManila = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-PH", {
        timeZone: "Asia/Manila",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

export const toNumber = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
