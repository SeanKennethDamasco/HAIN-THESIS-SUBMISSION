import hainLogo from "../../assets/hain_logo.png";

interface AdPreviewProps {
  title: string;
  body: string;
  imageUrl: string;
  ctaLabel: string;
  badge: string;
  priceText: string;
  advertiserName: string;
  advertiserLogoUrl: string;
}

// Mirrors the regular photo ad card shown in the HAIN newsfeed.
const AdPreview = ({
  title,
  body,
  imageUrl,
  ctaLabel,
  badge,
  priceText,
  advertiserName,
  advertiserLogoUrl,
}: AdPreviewProps) => (
  <div className="w-full max-w-[360px] rounded-[28px] bg-white p-4 shadow-sm ring-1 ring-slate-200">
    <div className="mb-3 flex items-center gap-3">
      <img
        src={advertiserLogoUrl || hainLogo}
        alt=""
        className="h-10 w-10 shrink-0 rounded-full border border-slate-200 bg-white object-cover"
      />
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-[#194132]">{advertiserName || "HAIN"}</p>
        <p className="text-xs text-slate-500">Sponsored</p>
      </div>
    </div>
    <div
      className="relative flex h-[330px] flex-col overflow-hidden rounded-[24px] bg-slate-300 bg-cover bg-center"
      style={imageUrl ? { backgroundImage: `url("${imageUrl}")` } : undefined}
    >
      {!imageUrl && (
        <div className="absolute inset-0 grid place-items-center text-sm font-semibold text-slate-500">
          Upload a photo to preview
        </div>
      )}
      <div
        className="absolute inset-0"
        style={{ background: "linear-gradient(to bottom, rgba(10,28,20,0) 50%, rgba(10,28,20,0.94) 100%)" }}
      />
      {badge && (
        <span className="absolute left-4 top-4 max-w-[70%] truncate rounded-full border border-white/90 bg-black/10 px-3 py-1 text-xs font-bold tracking-wide text-white">
          {badge}
        </span>
      )}
      <div className="relative mt-auto p-5">
        <h3 className="line-clamp-2 text-[23px] font-bold leading-tight text-white">
          {title || "Your headline here"}
        </h3>
        {body && <p className="mt-2 line-clamp-3 text-sm leading-5 text-white/85">{body}</p>}
        <div className="mt-4 flex items-center gap-3">
          <span className="inline-flex max-w-[70%] items-center gap-1.5 truncate rounded-full bg-white px-4 py-2 text-sm font-bold text-[#194132]">
            {ctaLabel || "Learn more"} <span aria-hidden>→</span>
          </span>
          {priceText && <span className="truncate text-sm font-bold text-white">{priceText}</span>}
        </div>
      </div>
    </div>
  </div>
);

export default AdPreview;
