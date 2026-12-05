import { useCallback, useEffect, useRef, useState } from "react";
import Footer from "../components/Footer";
import ConfirmActionModal from "../components/ConfirmActionModal";
import Pagination from "../components/Pagination";
import { DashboardMotionStyles, SkeletonBlock, fadeUpStyle } from "../components/DashboardOverview/DashboardMotion";
import { ReportToast } from "../components/ReportComponents/ReportTableUI";
import AdForm from "../components/AdsComponents/AdForm";
import {
  archiveAd,
  deleteAd,
  formatManila,
  getAdCapabilities,
  listAds,
  toNumber,
  unarchiveAd,
  updateAd,
  type Ad,
} from "../components/AdsComponents/adsApi";
import {
  ADS_PAGE_SIZE,
  UNAVAILABLE_CAPABILITIES,
  actionCopy,
  activationBlock,
  adsEmptyMessage,
  type AdAction,
  type AdCapabilities,
  type AdSort,
  type AdStatus,
  type AdStatusFilter,
} from "../components/AdsComponents/adsModel";
import { useAuth } from "../context/AuthContext";

const STATUS_TABS: { value: AdStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "live", label: "Live" },
  { value: "scheduled", label: "Scheduled" },
  { value: "ended", label: "Ended" },
  { value: "inactive", label: "Inactive" },
  { value: "archived", label: "Archived" },
];

const SORTS: { value: AdSort; label: string }[] = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "priority", label: "Highest priority" },
  { value: "title", label: "Title A-Z" },
  { value: "impressions", label: "Most impressions" },
];

const STATUS_STYLES: Record<AdStatus, { className: string; icon: string; label: string }> = {
  live: { className: "bg-emerald-100 text-emerald-800", icon: "play_circle", label: "Live" },
  scheduled: { className: "bg-sky-100 text-sky-800", icon: "schedule", label: "Scheduled" },
  ended: { className: "bg-slate-200 text-slate-700", icon: "event_busy", label: "Ended" },
  inactive: { className: "bg-red-100 text-red-700", icon: "pause_circle", label: "Inactive" },
  archived: { className: "bg-slate-100 text-slate-600", icon: "inventory_2", label: "Archived" },
};

const StatusPill = ({ status }: { status: AdStatus }) => {
  const style = STATUS_STYLES[status] ?? { className: "bg-slate-100 text-slate-600", icon: "help", label: String(status || "Unknown") };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${style.className}`}>
      <span className="material-icons text-sm leading-none" aria-hidden="true">{style.icon}</span>
      {style.label}
    </span>
  );
};

const useIsNarrow = () => {
  const query = "(max-width: 767px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return narrow;
};

type Mode = { kind: "list" } | { kind: "create" } | { kind: "edit"; ad: Ad };
const actionButton = "min-h-9 rounded-lg border px-3 py-1.5 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-50";

const Ads = () => {
  const { token } = useAuth();
  const narrow = useIsNarrow();
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [status, setStatus] = useState<AdStatusFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<AdSort>("newest");
  const [page, setPage] = useState(1);
  const [ads, setAds] = useState<Ad[]>([]);
  const [total, setTotal] = useState(0);
  const [capabilities, setCapabilities] = useState<AdCapabilities>(UNAVAILABLE_CAPABILITIES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [pending, setPending] = useState<{ action: AdAction; ad: Ad } | null>(null);
  const [working, setWorking] = useState(false);
  const latestRequest = useRef(0);
  const actionLock = useRef(false);

  const refresh = useCallback(async () => {
    // Switching tabs quickly must not let an older response overwrite a newer one.
    const requestId = ++latestRequest.current;
    setLoading(true);
    setError("");
    try {
      const result = await listAds(token, { status, search, sort, page });
      if (requestId !== latestRequest.current) return;
      const count = result.pagination?.total ?? result.ads.length;
      setAds(result.ads);
      setTotal(count);
      const lastPage = Math.max(1, Math.ceil(count / ADS_PAGE_SIZE));
      if (page > lastPage) setPage(lastPage);
    } catch (err) {
      if (requestId === latestRequest.current) {
        // Old rows would read as this view's results.
        setAds([]);
        setTotal(0);
        setError(err instanceof Error ? err.message : "Could not load ads.");
      }
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, [token, status, search, sort, page]);

  useEffect(() => {
    if (mode.kind === "list") void refresh();
  }, [mode.kind, refresh]);

  useEffect(() => {
    getAdCapabilities(token).then(setCapabilities).catch(() => setCapabilities(UNAVAILABLE_CAPABILITIES));
  }, [token]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const changeFilter = (apply: () => void) => {
    setAds([]);
    setPage(1);
    apply();
  };

  const confirmAction = async () => {
    if (!pending || actionLock.current) return;
    actionLock.current = true;
    const { action, ad } = pending;
    setWorking(true);
    setError("");
    try {
      if (action === "activate") await updateAd(token, ad.ad_id, { is_active: true });
      if (action === "deactivate") await updateAd(token, ad.ad_id, { is_active: false });
      if (action === "archive") await archiveAd(token, ad.ad_id);
      if (action === "unarchive") await unarchiveAd(token, ad.ad_id);
      if (action === "delete") await deleteAd(token, ad.ad_id);
      setToast(actionCopy(action, ad.title).done);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The ad could not be updated.");
    } finally {
      actionLock.current = false;
      setWorking(false);
      setPending(null);
    }
  };

  const editing = mode.kind !== "list";
  const copy = pending ? actionCopy(pending.action, pending.ad.title) : null;
  const statusTabs = STATUS_TABS.filter((tab) => tab.value !== "archived" || capabilities.archive.available);

  const renderActions = (ad: Ad) => {
    const archived = ad.status === "archived";
    const blocked = !ad.is_active ? activationBlock(ad) : null;
    return (
      <div className="flex flex-wrap justify-end gap-2">
        {!archived && (
          <button type="button" onClick={() => setMode({ kind: "edit", ad })} className={`${actionButton} border-slate-200 text-slate-700 hover:bg-slate-50`}>
            Edit
          </button>
        )}
        {!archived && (ad.is_active ? (
          <button type="button" onClick={() => setPending({ action: "deactivate", ad })} className={`${actionButton} border-amber-200 text-amber-800 hover:bg-amber-50`}>
            Deactivate
          </button>
        ) : (
          <button type="button" disabled={Boolean(blocked)} title={blocked ?? undefined} onClick={() => setPending({ action: "activate", ad })} className={`${actionButton} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}>
            Activate
          </button>
        ))}
        {capabilities.archive.available && (archived ? (
          <button type="button" onClick={() => setPending({ action: "unarchive", ad })} className={`${actionButton} border-slate-200 text-slate-700 hover:bg-slate-50`}>
            Restore
          </button>
        ) : (
          <button type="button" onClick={() => setPending({ action: "archive", ad })} className={`${actionButton} border-slate-200 text-slate-700 hover:bg-slate-50`}>
            Archive
          </button>
        ))}
        <button type="button" onClick={() => setPending({ action: "delete", ad })} className={`${actionButton} border-red-200 text-red-700 hover:bg-red-50`}>
          Delete
        </button>
      </div>
    );
  };

  const adBlockNote = (ad: Ad) => {
    const blocked = !ad.is_active && ad.status !== "archived" ? activationBlock(ad) : null;
    return blocked ? <p className="mt-1 text-xs text-slate-500" data-testid="activation-note">{blocked}</p> : null;
  };

  const empty = (
    <p className="px-4 py-12 text-center text-sm text-slate-500">{adsEmptyMessage({ status, search })}</p>
  );
  const loadFailed = (
    <p className="px-4 py-12 text-center text-sm text-slate-600">
      Ads could not be loaded.{" "}
      <button type="button" onClick={() => void refresh()} className="font-semibold text-primary underline">Retry</button>
    </p>
  );

  return (
    <section className="flex flex-col bg-[#EEF8F5]">
      <DashboardMotionStyles />
      <main className="flex flex-1 flex-col">
        <div className="flex-1 p-4 md:p-8">
          <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between" style={fadeUpStyle(0)}>
            <div>
              {editing && (
                <button
                  type="button"
                  onClick={() => setMode({ kind: "list" })}
                  className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-secondary hover:text-primary"
                >
                  <span className="material-icons text-base" aria-hidden="true">arrow_back</span> Back to ads
                </button>
              )}
              <h1 className="text-3xl font-bold text-primary">
                {mode.kind === "create" ? "New ad" : mode.kind === "edit" ? "Edit ad" : "Ads"}
              </h1>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-secondary">
                {editing
                  ? "Shown in the newsfeed to Freemium users after every 5th post. Times are in Philippine time."
                  : "Create and schedule newsfeed ads for Freemium users. Basic and Pro members never see ads."}
              </p>
            </div>
            {!editing && (
              <button
                type="button"
                onClick={() => setMode({ kind: "create" })}
                className="inline-flex min-h-10 items-center justify-center gap-1 rounded-[10px] bg-[#CD6C37] px-4 py-2 text-sm font-bold text-white transition-opacity hover:opacity-95"
              >
                <span className="material-icons text-base" aria-hidden="true">add</span> New ad
              </button>
            )}
          </div>

          {editing ? (
            <AdForm
              key={mode.kind === "edit" ? mode.ad.ad_id : "new"}
              token={token}
              ad={mode.kind === "edit" ? mode.ad : null}
              onCancel={() => setMode({ kind: "list" })}
              onSaved={(saved) => {
                setToast(`"${saved.title}" ${mode.kind === "edit" ? "updated" : "created"}.`);
                setMode({ kind: "list" });
              }}
            />
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white" style={fadeUpStyle(60)}>
              <div className="space-y-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1" role="tablist" aria-label="Ad status">
                    {statusTabs.map((tab) => (
                      <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={status === tab.value}
                        onClick={() => { if (tab.value !== status) changeFilter(() => setStatus(tab.value)); }}
                        className={`min-h-9 rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${status === tab.value ? "bg-[#194132] text-white" : "text-slate-600 hover:bg-slate-100"}`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                    <input
                      type="search"
                      aria-label="Search ads"
                      placeholder="Search title or advertiser"
                      value={searchInput}
                      maxLength={100}
                      onChange={(event) => setSearchInput(event.target.value)}
                      className="min-h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm focus:border-[#194132] focus:outline-none focus:ring-2 focus:ring-[#194132]/20 sm:w-56 sm:flex-none"
                    />
                    <select
                      aria-label="Sort ads"
                      value={sort}
                      onChange={(event) => changeFilter(() => setSort(event.target.value as AdSort))}
                      className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm focus:border-[#194132] focus:outline-none focus:ring-2 focus:ring-[#194132]/20"
                    >
                      {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                    <button
                      type="button"
                      onClick={() => void refresh()}
                      disabled={loading}
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <span className="material-icons text-base" aria-hidden="true">refresh</span> Refresh
                    </button>
                  </div>
                </div>
              </div>

              {error && <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{error}</p>}

              {loading && ads.length === 0 ? (
                <div className="space-y-3 p-4" role="status" aria-label="Loading ads">
                  {Array.from({ length: 3 }).map((_, index) => <SkeletonBlock key={index} className="h-14 w-full" />)}
                </div>
              ) : error && ads.length === 0 ? (
                loadFailed
              ) : ads.length === 0 ? (
                empty
              ) : narrow ? (
                <ul className="divide-y divide-slate-100" aria-label="Ads">
                  {ads.map((ad) => (
                    <li key={ad.ad_id} className="space-y-3 p-4">
                      <div className="flex items-start gap-3">
                        <img src={ad.image_url} alt="" className="h-14 w-14 shrink-0 rounded-lg bg-slate-100 object-cover" />
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-bold text-primary">{ad.title}</p>
                          <p className="text-xs text-slate-500">{ad.advertiser_name || "HAIN"}</p>
                          <div className="mt-1"><StatusPill status={ad.status} /></div>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600">
                        {ad.starts_at ? formatManila(ad.starts_at) : "Starts immediately"} to {ad.ends_at ? formatManila(ad.ends_at) : "no end date"}
                      </p>
                      <p className="text-xs text-slate-600">
                        Priority {ad.priority} · {toNumber(ad.impressions).toLocaleString()} impressions · {toNumber(ad.clicks).toLocaleString()} clicks · {toNumber(ad.ctr).toFixed(2)}% CTR
                      </p>
                      {adBlockNote(ad)}
                      {renderActions(ad)}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1040px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs font-bold text-slate-500">
                      <tr>
                        <th className="px-4 py-3">Ad</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Schedule (PH time)</th>
                        <th className="px-4 py-3 text-right">Priority</th>
                        <th className="px-4 py-3 text-right">Impressions</th>
                        <th className="px-4 py-3 text-right">Clicks</th>
                        <th className="px-4 py-3 text-right">CTR</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ads.map((ad) => (
                        <tr key={ad.ad_id} className="align-middle hover:bg-slate-50/70">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <img src={ad.image_url} alt="" className="h-14 w-14 shrink-0 rounded-lg bg-slate-100 object-cover" />
                              <div className="min-w-0">
                                <p className="max-w-[240px] truncate font-bold text-primary">{ad.title}</p>
                                <p className="text-xs text-slate-500">{ad.advertiser_name || "HAIN"}</p>
                                <span className="text-xs text-slate-500">Image ad</span>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <StatusPill status={ad.status} />
                            {adBlockNote(ad)}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <p><span className="text-slate-400">Start</span> {ad.starts_at ? formatManila(ad.starts_at) : "Immediately"}</p>
                            <p><span className="text-slate-400">End</span> {ad.ends_at ? formatManila(ad.ends_at) : "No end date"}</p>
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">{ad.priority}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{toNumber(ad.impressions).toLocaleString()}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{toNumber(ad.clicks).toLocaleString()}</td>
                          <td className="px-4 py-3 text-right tabular-nums">{toNumber(ad.ctr).toFixed(2)}%</td>
                          <td className="px-4 py-3">{renderActions(ad)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {!error && total > 0 ? (
                <Pagination
                  currentPage={page}
                  totalPages={Math.max(1, Math.ceil(total / ADS_PAGE_SIZE))}
                  totalItems={total}
                  pageSize={ADS_PAGE_SIZE}
                  itemLabel="ads"
                  onPageChange={setPage}
                />
              ) : null}
            </div>
          )}
        </div>
      </main>
      <Footer />

      <ReportToast message={toast} onClose={() => setToast("")} />

      <ConfirmActionModal
        open={Boolean(pending)}
        title={copy?.title}
        message={copy?.message ?? ""}
        confirmLabel={copy?.confirm}
        danger={copy?.danger}
        loading={working}
        onCancel={() => setPending(null)}
        onConfirm={() => void confirmAction()}
      />
    </section>
  );
};

export default Ads;
