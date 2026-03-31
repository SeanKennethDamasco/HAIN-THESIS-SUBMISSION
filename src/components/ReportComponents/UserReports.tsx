import { useState } from "react";

interface UserReport {
  id: number;
  reportedBy: string;
  context: string;
  reportedUser: {
    name: string;
    avatar: string;
  };
  reason: "Copyright" | "Spamming" | "Trolling" | "Inappropriate Content";
  timestamp: string;
}

const reasonStyles: Record<UserReport["reason"], React.CSSProperties> = {
  Copyright: { backgroundColor: "#f1f5f9", color: "#475569" },
  Spamming: { backgroundColor: "#ffedd5", color: "#c2410c" },
  Trolling: { backgroundColor: "#f3f4f6", color: "#4b5563" },
  "Inappropriate Content": { backgroundColor: "#f3e8ff", color: "#7e22ce" },
};

const mockData: UserReport[] = [
  {
    id: 1,
    reportedBy: "Alex Rivera",
    context: "DM Harassment",
    reportedUser: {
      name: "Marcus Thorne",
      avatar: "https://i.pravatar.cc/150?u=1",
    },
    reason: "Copyright",
    timestamp: "Oct 24, 10:20",
  },
  {
    id: 2,
    reportedBy: "Jordan Smith",
    context: "Post Comments",
    reportedUser: {
      name: "Elena Vance",
      avatar: "https://i.pravatar.cc/150?u=2",
    },
    reason: "Spamming",
    timestamp: "Oct 24, 09:45",
  },
  {
    id: 3,
    reportedBy: "Taylor Reed",
    context: "Community Chat",
    reportedUser: {
      name: "Liam Karter",
      avatar: "https://i.pravatar.cc/150?u=3",
    },
    reason: "Trolling",
    timestamp: "Oct 23, 16:15",
  },
];

const ITEMS_PER_PAGE = 3;

const UserReports = () => {
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.ceil(mockData.length / ITEMS_PER_PAGE);
  const paginated = mockData.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div
        className="overflow-x-auto w-full"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        <style>{`.hide-scroll::-webkit-scrollbar { display: none; }`}</style>
        <table
          className="hide-scroll w-full text-left border-collapse" // Ginamit ang w-full dito
          style={{ minWidth: "900px" }} // Maintain min-width para sa horizontal scroll sa mobile
        >
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
              {/* Dito natin aayusin: 
          - Walang fixed % width para mag-expand sila 
          - Pwede tayong maglagay ng padding (px-6) para lumuwag
      */}
              <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider">
                Reported By
              </th>
              <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider">
                Reported User
              </th>
              <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-center">
                Reason
              </th>
              <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider">
                Timestamp
              </th>
              {/* Itong Actions, gawin nating right-aligned para dumikit sa dulo ng container */}
              <th className="px-6 py-4 text-xs font-bold uppercase tracking-wider text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginated.map((report) => (
              <tr
                key={report.id}
                className="hover:bg-slate-50/50 transition-colors"
              >
                <td className="px-6 py-4 whitespace-nowrap">
                  <p className="text-sm font-semibold text-slate-700">
                    {report.reportedBy}
                  </p>
                  <p className="text-xs text-slate-500">
                    Context: {report.context}
                  </p>
                </td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <div className="flex items-center gap-3">
                    <img
                      src={report.reportedUser.avatar}
                      className="w-8 h-8 rounded-full"
                      alt=""
                    />
                    <span className="text-sm font-semibold text-slate-700">
                      {report.reportedUser.name}
                    </span>
                  </div>
                </td>
                <td className="px-6 py-4 text-center">
                  <span
                    style={reasonStyles[report.reason]}
                    className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase"
                  >
                    {report.reason}
                  </span>
                </td>
                <td className="px-6 py-4 text-sm text-slate-500 whitespace-nowrap">
                  {report.timestamp}
                </td>
                <td className="px-6 py-4">
                  <div className="flex gap-2 justify-end">
                    {" "}
                    {/* justify-end para sumagad sa kanan */}
                    <button
                      style={{ backgroundColor: "#f59e0b" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded-md"
                    >
                      Warn
                    </button>
                    <button
                      style={{ backgroundColor: "#D97706" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded-md"
                    >
                      Restrict Profile
                    </button>
                    <button
                      style={{ backgroundColor: "#E14B38" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded-md"
                    >
                      Ban
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
        <p className="text-xs text-slate-500 font-medium">
          Showing {paginated.length} of {mockData.length} pending reports
        </p>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF8F5] hover:text-primary transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-lg">
              chevron_left
            </span>
          </button>

          {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
            <button
              key={page}
              onClick={() => setCurrentPage(page)}
              style={{
                backgroundColor: currentPage === page ? "#1B4332" : "",
                color: currentPage === page ? "white" : "#475569",
                borderRadius: "0.375rem",
              }}
              className="w-8 h-8 flex items-center justify-center text-xs font-medium transition-colors"
              onMouseEnter={(e) => {
                if (currentPage !== page) {
                  e.currentTarget.style.backgroundColor = "#d1fae5";
                  e.currentTarget.style.color = "#1B4332";
                }
              }}
              onMouseLeave={(e) => {
                if (currentPage !== page) {
                  e.currentTarget.style.backgroundColor = "";
                  e.currentTarget.style.color = "#475569";
                }
              }}
            >
              {page}
            </button>
          ))}

          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF8F5] hover:text-primary transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-lg">
              chevron_right
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default UserReports;
