import { useState } from "react";
import CommentReportModal from "./CommentReportModal";

export interface CommentReportType {
  id: number;
  reportId: string;
  author: string;
  authorSince: string;
  totalComments: number;
  priorFlags: number;
  avatar: string;
  commentedIn: string;
  commentPreview: string;
  fullComment: string;
  reason: "Harassment" | "Spam" | "Inappropriate" | "Copyright";
  reportedBy: string;
  reportedAt: string;
  timestamp: string;
  reportDescription: string;
  status: "Reviewing" | "Pending";
}

const reasonStyles: Record<CommentReportType["reason"], React.CSSProperties> = {
  Harassment:    { backgroundColor: "#fee2e2", color: "#b91c1c" },
  Spam:          { backgroundColor: "#ffedd5", color: "#c2410c" },
  Inappropriate: { backgroundColor: "#f1f5f9", color: "#475569" },
  Copyright:     { backgroundColor: "#eff6ff", color: "#1d4ed8" },
};

const sampleReports: CommentReportType[] = [
  {
    id: 1,
    reportId: "#8429",
    author: "Juan Dela Cruz",
    authorSince: "Oct 2023",
    totalComments: 12,
    priorFlags: 3,
    avatar: "https://i.pravatar.cc/150?img=11",
    commentedIn: "Rabiya Mateo's Post",
    commentPreview: '"This recipe is absolute trash..."',
    fullComment: "This recipe is absolute trash and only an idiot would use pre-cooked chicken. Get a life and learn to cook properly instead of posting this garbage.",
    reason: "Harassment",
    reportedBy: "Sarah Jenkins",
    reportedAt: "4 hours ago",
    timestamp: "Oct 24, 2023\n10:30 AM",
    reportDescription: "This user is using offensive slang in a public recipe thread. It makes the community feel unwelcoming for new cooks.",
    status: "Reviewing",
  },
  {
    id: 2,
    reportId: "#8430",
    author: "Maria Santos",
    authorSince: "Jan 2023",
    totalComments: 45,
    priorFlags: 1,
    avatar: "https://i.pravatar.cc/150?img=5",
    commentedIn: "Adobo Masterclass",
    commentPreview: '"CHECK OUT THIS LINK FOR FREE..."',
    fullComment: "CHECK OUT THIS LINK FOR FREE recipes and cooking tips! Visit www.fakesite.com now! Limited time only!",
    reason: "Spam",
    reportedBy: "Carlo Reyes",
    reportedAt: "2 hours ago",
    timestamp: "Oct 24, 2023\n09:15 AM",
    reportDescription: "This user keeps posting spam links in the comment section of multiple recipes.",
    status: "Pending",
  },
  {
    id: 3,
    reportId: "#8431",
    author: "Elena Reyes",
    authorSince: "Mar 2022",
    totalComments: 78,
    priorFlags: 0,
    avatar: "https://i.pravatar.cc/150?img=9",
    commentedIn: "Sinigang Secrets",
    commentPreview: '"I don\'t like the way you talk about loc..."',
    fullComment: "I don't like the way you talk about local cuisine. It's disgusting and you should be ashamed.",
    reason: "Inappropriate",
    reportedBy: "Ana Lim",
    reportedAt: "Yesterday",
    timestamp: "Oct 23, 2023\n04:45 PM",
    reportDescription: "The comment contains inappropriate language directed at the recipe author.",
    status: "Pending",
  },
  {
    id: 4,
    reportId: "#8432",
    author: "Carlos Garcia",
    authorSince: "Jun 2021",
    totalComments: 134,
    priorFlags: 2,
    avatar: "https://i.pravatar.cc/150?img=15",
    commentedIn: "BBQ Night Extravaganza",
    commentPreview: '"This is a stolen photo from my..."',
    fullComment: "This is a stolen photo from my personal blog. I own the rights to this image and demand it be removed immediately.",
    reason: "Copyright",
    reportedBy: "Carlos Garcia",
    reportedAt: "Yesterday",
    timestamp: "Oct 23, 2023\n02:10 PM",
    reportDescription: "The user claims this post contains copyrighted material taken from their personal blog without permission.",
    status: "Pending",
  },
  {
    id: 5,
    reportId: "#8433",
    author: "Maria Santos",
    authorSince: "Jan 2023",
    totalComments: 45,
    priorFlags: 1,
    avatar: "https://i.pravatar.cc/150?img=5",
    commentedIn: "Adobo Masterclass",
    commentPreview: '"CHECK OUT THIS LINK FOR FREE..."',
    fullComment: "CHECK OUT THIS LINK FOR FREE recipes and cooking tips!",
    reason: "Spam",
    reportedBy: "Carlo Reyes",
    reportedAt: "2 hours ago",
    timestamp: "Oct 24, 2023\n09:15 AM",
    reportDescription: "This user keeps posting spam links in the comment section.",
    status: "Pending",
  },
  {
    id: 6,
    reportId: "#8434",
    author: "Elena Reyes",
    authorSince: "Mar 2022",
    totalComments: 78,
    priorFlags: 0,
    avatar: "https://i.pravatar.cc/150?img=9",
    commentedIn: "Sinigang Secrets",
    commentPreview: '"I don\'t like the way you talk about loc..."',
    fullComment: "I don't like the way you talk about local cuisine. It's disgusting.",
    reason: "Inappropriate",
    reportedBy: "Ana Lim",
    reportedAt: "Yesterday",
    timestamp: "Oct 23, 2023\n04:45 PM",
    reportDescription: "The comment contains inappropriate language directed at the recipe author.",
    status: "Pending",
  },
  {
    id: 7,
    reportId: "#8435",
    author: "Carlos Garcia",
    authorSince: "Jun 2021",
    totalComments: 134,
    priorFlags: 2,
    avatar: "https://i.pravatar.cc/150?img=15",
    commentedIn: "BBQ Night Extravaganza",
    commentPreview: '"This is a stolen photo from my..."',
    fullComment: "This is a stolen photo from my personal blog. I own the rights to this image.",
    reason: "Copyright",
    reportedBy: "Carlos Garcia",
    reportedAt: "Yesterday",
    timestamp: "Oct 23, 2023\n02:10 PM",
    reportDescription: "The user claims this post contains copyrighted material.",
    status: "Pending",
  },
];

const ITEMS_PER_PAGE = 7;

const CommentReports = () => {
  const [reports, setReports] = useState<CommentReportType[]>(sampleReports);
  const [selectedReport, setSelectedReport] = useState<CommentReportType | null>(null);
  const [currentPage, setCurrentPage] = useState(1);

  const totalPages = Math.ceil(reports.length / ITEMS_PER_PAGE);
  const paginated = reports.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE
  );

  const handleIgnore = (id: number) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
    setSelectedReport(null);
  };

  const handleKeepOnline = (id: number) => {
    setReports((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: "Pending" as const } : r))
    );
    setSelectedReport(null);
  };

  const handleDeleteAndFlag = (id: number) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
    setSelectedReport(null);
  };

  const handlePermBan = (id: number) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
    setSelectedReport(null);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mt-6">

      <div className="overflow-x-auto w-full">
        <table
          className="text-left border-collapse table-auto"
          style={{ minWidth: "900px" }}
        >
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-[180px]">
                Author
              </th>
              <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-[200px]">
                Reported Comment
              </th>
              <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-[130px]">
                Reason
              </th>
              <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-[130px]">
                Timestamp
              </th>
              <th className="px-4 py-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-[130px]">
                Action Buttons
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {paginated.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-16 text-center text-gray-400 text-sm">
                  No pending reports.
                </td>
              </tr>
            ) : (
              paginated.map((report) => (
                <tr
                  key={report.id}
                  onClick={() => setSelectedReport(report)}
                  className="hover:bg-[#EEF8F5] transition-colors cursor-pointer"
                >
                  {/* ✅ Author — smaller avatar, less padding */}
                  <td className="px-6 py-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={report.avatar}
                        alt={report.author}
                        className="w-8 h-8 rounded-full object-cover border border-slate-200 flex-shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-700 truncate">
                          {report.author}
                        </p>
                        <p className="text-xs text-slate-400 truncate">
                          Commented in {report.commentedIn}
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Reported Comment */}
                  <td className="px-6 py-3">
                    <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed">
                      {report.commentPreview}
                    </p>
                  </td>

                  {/* Reason */}
                  <td className="px-6 py-3">
                    <span
                      style={reasonStyles[report.reason]}
                      className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase"
                    >
                      {report.reason}
                    </span>
                  </td>

                  {/* Timestamp */}
                  <td className="px-6 py-3">
                    {report.timestamp.split("\n").map((line, i) => (
                      <p
                        key={i}
                        className={
                          i === 0
                            ? "text-sm text-slate-500"
                            : "text-xs text-slate-400 mt-0.5"
                        }
                      >
                        {line}
                      </p>
                    ))}
                  </td>

                  {/* ✅ 3 Action buttons */}
                  <td
                    className="px-4 py-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => handleKeepOnline(report.id)}
                        style={{ backgroundColor: "#f59e0b" }}
                        className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                      >
                        Warn
                      </button>
                      <button
                        onClick={() => handleDeleteAndFlag(report.id)}
                        style={{ backgroundColor: "#D97706" }}
                        className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                      >
                        Remove Content
                      </button>
                      <button
                        onClick={() => handlePermBan(report.id)}
                        style={{ backgroundColor: "#E14B38" }}
                        className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                      >
                        Ban
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* ✅ Pagination */}
      <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
        <p className="text-xs text-slate-500 font-medium">
          Showing {paginated.length} of {reports.length} pending reports
        </p>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF8F5] hover:text-primary transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-lg">chevron_left</span>
          </button>

          {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
            <button
              key={page}
              onClick={() => setCurrentPage(page)}
              className={`w-8 h-8 flex items-center justify-center rounded-md text-xs font-medium transition-colors ${
                currentPage === page
                  ? "bg-primary text-white font-bold"
                  : "text-slate-600 hover:bg-[#EEF8F5] hover:text-primary"
              }`}
            >
              {page}
            </button>
          ))}

          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            className="w-8 h-8 flex items-center justify-center rounded-md text-slate-400 hover:bg-[#EEF8F5] hover:text-primary transition-colors disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-lg">chevron_right</span>
          </button>
        </div>
      </div>

      {/* Modal */}
      <CommentReportModal
        report={selectedReport}
        onClose={() => setSelectedReport(null)}
        onIgnore={handleIgnore}
        onKeepOnline={handleKeepOnline}
        onDeleteAndFlag={handleDeleteAndFlag}
      />
    </div>
  );
};

export default CommentReports;