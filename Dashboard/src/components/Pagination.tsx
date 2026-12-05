import { useEffect, useId, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

type PaginationProps = {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  disabled?: boolean;
  className?: string;
  extraContent?: ReactNode;
  actions?: ReactNode;
};

const getPageItems = (currentPage: number, totalPages: number): Array<number | "ellipsis"> => {
  const pageCount = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, currentPage), pageCount);

  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }

  const pages = new Set([1, pageCount, safePage, safePage - 1, safePage + 1]);

  if (safePage <= 4) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
    pages.add(5);
  }

  if (safePage >= pageCount - 3) {
    pages.add(pageCount - 1);
    pages.add(pageCount - 2);
    pages.add(pageCount - 3);
    pages.add(pageCount - 4);
  }

  const sortedPages = Array.from(pages)
    .filter((page) => page >= 1 && page <= pageCount)
    .sort((a, b) => a - b);

  return sortedPages.reduce<Array<number | "ellipsis">>((items, page, index) => {
    const previousPage = sortedPages[index - 1];
    if (previousPage && page - previousPage > 1) {
      items.push("ellipsis");
    }
    items.push(page);
    return items;
  }, []);
};

const Pagination = ({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  itemLabel = "entries",
  disabled = false,
  className = "",
  extraContent,
  actions,
}: PaginationProps) => {
  const pageCount = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, currentPage), pageCount);
  const startItem = totalItems > 0 ? (safePage - 1) * pageSize + 1 : 0;
  const endItem = Math.min(safePage * pageSize, totalItems);
  const pageItems = getPageItems(safePage, pageCount);
  const showJumpInput = pageCount > 7;
  const [jumpPage, setJumpPage] = useState(String(safePage));
  const jumpInputId = useId();

  useEffect(() => {
    setJumpPage(String(safePage));
  }, [safePage]);

  const goToPage = (page: number) => {
    if (disabled) return;
    onPageChange(Math.min(Math.max(1, page), pageCount));
  };

  const submitJump = () => {
    const page = Number(jumpPage);
    if (!Number.isFinite(page)) {
      setJumpPage(String(safePage));
      return;
    }
    goToPage(page);
  };

  return (
    <div
      className={`mt-auto flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${className}`}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-500">
          Showing {startItem}-{endItem} of {totalItems} {itemLabel}
        </p>
        {extraContent ? <div className="mt-1">{extraContent}</div> : null}
      </div>

      <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
        {actions}
        <nav
          className="flex max-w-full flex-wrap items-center gap-1.5"
          aria-label="Pagination"
        >
        <button
          type="button"
          onClick={() => goToPage(safePage - 1)}
          disabled={safePage === 1 || disabled}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Previous page"
        >
          <ChevronLeft size={16} />
        </button>

        {pageItems.map((item, index) =>
          item === "ellipsis" ? (
            <span
              key={`pagination-ellipsis-${index}`}
              className="flex h-9 w-9 items-center justify-center text-sm text-slate-400"
            >
              ...
            </span>
          ) : (
            <button
              type="button"
              key={item}
              onClick={() => goToPage(item)}
              aria-current={safePage === item ? "page" : undefined}
              className={`h-9 w-9 rounded-md text-sm font-semibold transition-all ${
                safePage === item
                  ? "bg-primary text-white shadow-sm"
                  : "border border-slate-200 bg-white text-slate-600 hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
              }`}
            >
              {item}
            </button>
          ),
        )}

        <button
          type="button"
          onClick={() => goToPage(safePage + 1)}
          disabled={safePage === pageCount || totalItems === 0 || disabled}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
          aria-label="Next page"
        >
          <ChevronRight size={16} />
        </button>
      </nav>

        {showJumpInput ? (
          <div className="flex items-center gap-2 pl-1">
            <label className="text-xs font-semibold text-slate-500" htmlFor={jumpInputId}>
              Go to
            </label>
            <input
              id={jumpInputId}
              type="number"
              min={1}
              max={pageCount}
              value={jumpPage}
              disabled={disabled}
              onChange={(event) => setJumpPage(event.target.value)}
              onBlur={submitJump}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur();
                }
                if (event.key === "Escape") {
                  setJumpPage(String(safePage));
                  event.currentTarget.blur();
                }
              }}
              className="h-9 w-16 rounded-md border border-slate-200 bg-white px-2 text-center text-sm font-semibold text-slate-700 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
};

export default Pagination;
