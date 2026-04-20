import { useState } from "react";
import {
  ReportActionButton,
  ReportBadge,
  ReportPagination,
  ReportTableShell,
  reportCellClass,
  reportHeaderCellClass,
  reportRowClass,
} from "./ReportTableUI";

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
    <ReportTableShell
      footer={
        <ReportPagination
          currentPage={currentPage}
          totalPages={totalPages}
          visibleCount={paginated.length}
          totalCount={mockData.length}
          onPageChange={setCurrentPage}
        />
      }
    >
      <thead>
        <tr className="bg-slate-50 border-b border-slate-200">
          <th className={`${reportHeaderCellClass} w-[22%]`}>Reported By</th>
          <th className={`${reportHeaderCellClass} w-[25%]`}>Reported User</th>
          <th className={`${reportHeaderCellClass} w-[18%]`}>Reason</th>
          <th className={`${reportHeaderCellClass} w-[15%]`}>Timestamp</th>
          <th className={`${reportHeaderCellClass} w-[20%] text-right`}>Actions</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {paginated.map((report) => (
          <tr key={report.id} className={reportRowClass}>
            <td className={`${reportCellClass} whitespace-nowrap`}>
              <p className="text-sm font-semibold text-slate-700">{report.reportedBy}</p>
              <p className="text-xs text-slate-500">Context: {report.context}</p>
            </td>
            <td className={`${reportCellClass} whitespace-nowrap`}>
              <div className="flex items-center gap-3">
                <img
                  src={report.reportedUser.avatar}
                  className="w-8 h-8 rounded-full border border-slate-200 object-cover flex-shrink-0"
                  alt={report.reportedUser.name}
                />
                <span className="text-sm font-semibold text-slate-700">
                  {report.reportedUser.name}
                </span>
              </div>
            </td>
            <td className={reportCellClass}>
              <ReportBadge style={reasonStyles[report.reason]}>{report.reason}</ReportBadge>
            </td>
            <td className={`${reportCellClass} text-sm text-slate-500 whitespace-nowrap`}>
              {report.timestamp}
            </td>
            <td className={reportCellClass}>
              <div className="flex gap-2 justify-end">
                <ReportActionButton variant="warn">Warn</ReportActionButton>
                <ReportActionButton variant="remove">Restrict Profile</ReportActionButton>
                <ReportActionButton variant="danger">Ban</ReportActionButton>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </ReportTableShell>
  );
};

export default UserReports;
