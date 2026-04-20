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

type ReasonType = "SPAM CONTENT" | "INAPPROPRIATE" | "DUPLICATE";

interface RecipeReport {
  id: number;
  image: string;
  name: string;
  reportedBy: string;
  reason: ReasonType;
  date: string;
  time: string;
}

const reasonStyles: Record<ReasonType, React.CSSProperties> = {
  "SPAM CONTENT": { backgroundColor: "#FEF3C7", color: "#D97706" },
  "INAPPROPRIATE": { backgroundColor: "#FFE4E6", color: "#F43F5E" },
  "DUPLICATE": { backgroundColor: "#DBEAFE", color: "#3B82F6" },
};

const mockData: RecipeReport[] = [
  {
    id: 1,
    image: "https://images.unsplash.com/photo-1555949258-eb67b1ef0ceb?w=80&h=80&fit=crop",
    name: "Classic Pesto Genovese",
    reportedBy: "User123",
    reason: "SPAM CONTENT",
    date: "Oct 24, 2023",
    time: "14:22 PM",
  },
  {
    id: 2,
    image: "https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=80&h=80&fit=crop",
    name: "Velvet Dream Cake",
    reportedBy: "ModTeam",
    reason: "INAPPROPRIATE",
    date: "Oct 23, 2023",
    time: "09:15 AM",
  },
  {
    id: 3,
    image: "https://images.unsplash.com/photo-1610970881699-44a5587cabec?w=80&h=80&fit=crop",
    name: "Ultimate Green Smoothie",
    reportedBy: "Admin",
    reason: "DUPLICATE",
    date: "Oct 22, 2023",
    time: "18:40 PM",
  },
  {
    id: 4,
    image: "https://images.unsplash.com/photo-1555949258-eb67b1ef0ceb?w=80&h=80&fit=crop",
    name: "Classic Pesto Genovese",
    reportedBy: "User123",
    reason: "SPAM CONTENT",
    date: "Oct 24, 2023",
    time: "14:22 PM",
  },
  {
    id: 5,
    image: "https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=80&h=80&fit=crop",
    name: "Velvet Dream Cake",
    reportedBy: "ModTeam",
    reason: "INAPPROPRIATE",
    date: "Oct 23, 2023",
    time: "09:15 AM",
  },
  {
    id: 6,
    image: "https://images.unsplash.com/photo-1610970881699-44a5587cabec?w=80&h=80&fit=crop",
    name: "Ultimate Green Smoothie",
    reportedBy: "Admin",
    reason: "DUPLICATE",
    date: "Oct 22, 2023",
    time: "18:40 PM",
  },
];

const ITEMS_PER_PAGE = 6;

const RecipeReports = () => {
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
          <th className={`${reportHeaderCellClass} w-[50%]`}>
            Reported Generated Recipe
          </th>
          <th className={`${reportHeaderCellClass} w-[15%]`}>Reason</th>
          <th className={`${reportHeaderCellClass} w-[15%]`}>Timestamp</th>
          <th className={`${reportHeaderCellClass} w-[20%] text-right`}>Actions</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {paginated.map((report) => (
          <tr key={report.id} className={reportRowClass}>
            <td className={reportCellClass}>
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-md bg-slate-100 flex-shrink-0 overflow-hidden border border-slate-200">
                  <img src={report.image} alt={report.name} className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800 truncate">{report.name}</p>
                  <p className="text-xs text-slate-500 truncate">
                    Reported by: {report.reportedBy}
                  </p>
                </div>
              </div>
            </td>

            <td className={reportCellClass}>
              <ReportBadge style={reasonStyles[report.reason]}>{report.reason}</ReportBadge>
            </td>

            <td className={reportCellClass}>
              <p className="text-sm text-slate-700 whitespace-nowrap">{report.date}</p>
              <p className="text-xs text-slate-400 whitespace-nowrap">{report.time}</p>
            </td>

            <td className={reportCellClass}>
              <div className="flex justify-end gap-2">
                <ReportActionButton variant="neutral">Keep Recipe</ReportActionButton>
                <ReportActionButton variant="danger">Remove</ReportActionButton>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </ReportTableShell>
  );
};

export default RecipeReports;
