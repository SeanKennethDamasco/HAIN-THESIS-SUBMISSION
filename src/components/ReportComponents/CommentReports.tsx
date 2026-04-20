import { useState } from "react";
import CommentReportModal from "./CommentReportModal";
import {
  ReportActionButton,
  ReportBadge,
  ReportPagination,
  ReportTableShell,
  reportCellClass,
  reportHeaderCellClass,
  reportRowClass,
} from "./ReportTableUI";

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
  Harassment: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  Spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  Inappropriate: { backgroundColor: "#f1f5f9", color: "#475569" },
  Copyright: { backgroundColor: "#eff6ff", color: "#1d4ed8" },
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
    fullComment:
      "This recipe is absolute trash and only an idiot would use pre-cooked chicken. Get a life and learn to cook properly instead of posting this garbage.",
    reason: "Harassment",
    reportedBy: "Sarah Jenkins",
    reportedAt: "4 hours ago",
    timestamp: "Oct 24, 2023\n10:30 AM",
    reportDescription:
      "This user is using offensive slang in a public recipe thread. It makes the community feel unwelcoming for new cooks.",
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
    fullComment:
      "CHECK OUT THIS LINK FOR FREE recipes and cooking tips! Visit www.fakesite.com now! Limited time only!",
    reason: "Spam",
    reportedBy: "Carlo Reyes",
    reportedAt: "2 hours ago",
    timestamp: "Oct 24, 2023\n09:15 AM",
    reportDescription:
      "This user keeps posting spam links in the comment section of multiple recipes.",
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
    fullComment:
      "I don't like the way you talk about local cuisine. It's disgusting and you should be ashamed.",
    reason: "Inappropriate",
    reportedBy: "Ana Lim",
    reportedAt: "Yesterday",
    timestamp: "Oct 23, 2023\n04:45 PM",
    reportDescription:
      "The comment contains inappropriate language directed at the recipe author.",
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
    fullComment:
      "This is a stolen photo from my personal blog. I own the rights to this image and demand it be removed immediately.",
    reason: "Copyright",
    reportedBy: "Carlos Garcia",
    reportedAt: "Yesterday",
    timestamp: "Oct 23, 2023\n02:10 PM",
    reportDescription:
      "The user claims this post contains copyrighted material taken from their personal blog without permission.",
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
    reportDescription:
      "The comment contains inappropriate language directed at the recipe author.",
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
    currentPage * ITEMS_PER_PAGE,
  );

  const handleIgnore = (id: number) => {
    setReports((prev) => prev.filter((r) => r.id !== id));
    setSelectedReport(null);
  };

  const handleKeepOnline = (id: number) => {
    setReports((prev) =>
      prev.map((r) => (r.id === id ? { ...r, status: "Pending" as const } : r)),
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
    <>
      <ReportTableShell
        footer={
          <ReportPagination
            currentPage={currentPage}
            totalPages={totalPages}
            visibleCount={paginated.length}
            totalCount={reports.length}
            onPageChange={setCurrentPage}
          />
        }
      >
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200">
            <th className={`${reportHeaderCellClass} w-[25%]`}>Author</th>
            <th className={`${reportHeaderCellClass} w-[30%]`}>Reported Comment</th>
            <th className={`${reportHeaderCellClass} w-[15%]`}>Reason</th>
            <th className={`${reportHeaderCellClass} w-[15%]`}>Timestamp</th>
            <th className={`${reportHeaderCellClass} w-[15%] text-right`}>Actions</th>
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
                className={`${reportRowClass} cursor-pointer`}
              >
                <td className={reportCellClass}>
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

                <td className={reportCellClass}>
                  <p className="text-sm text-slate-600 line-clamp-2 leading-relaxed">
                    {report.commentPreview}
                  </p>
                </td>

                <td className={reportCellClass}>
                  <ReportBadge style={reasonStyles[report.reason]}>{report.reason}</ReportBadge>
                </td>

                <td className={reportCellClass}>
                  {report.timestamp.split("\n").map((line, i) => (
                    <p
                      key={line}
                      className={
                        i === 0
                          ? "text-sm text-slate-500 whitespace-nowrap"
                          : "text-xs text-slate-400 mt-0.5 whitespace-nowrap"
                      }
                    >
                      {line}
                    </p>
                  ))}
                </td>

                <td className={reportCellClass} onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-2">
                    <ReportActionButton
                      onClick={() => handleKeepOnline(report.id)}
                      variant="warn"
                    >
                      Warn
                    </ReportActionButton>
                    <ReportActionButton
                      onClick={() => handleDeleteAndFlag(report.id)}
                      variant="remove"
                    >
                      Remove Content
                    </ReportActionButton>
                    <ReportActionButton onClick={() => handlePermBan(report.id)} variant="danger">
                      Ban
                    </ReportActionButton>
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </ReportTableShell>

      <CommentReportModal
        report={selectedReport}
        onClose={() => setSelectedReport(null)}
        onIgnore={handleIgnore}
        onKeepOnline={handleKeepOnline}
        onDeleteAndFlag={handleDeleteAndFlag}
      />
    </>
  );
};

export default CommentReports;
