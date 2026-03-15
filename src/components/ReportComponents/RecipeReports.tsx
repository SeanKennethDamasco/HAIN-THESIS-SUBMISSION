import { useState } from "react";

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
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="overflow-x-auto w-full">
        <table
          className="text-left border-collapse w-full"
          style={{ minWidth: "900px" }}
        >
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[40%]">
                Reported Generated Recipe
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[20%]">
                Reason
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[20%]">
                Timestamp
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[20%]">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginated.map((report) => (
              <tr key={report.id} className="hover:bg-slate-50/50 transition-colors">
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded bg-slate-100 flex-shrink-0 overflow-hidden border border-slate-200">
                      <img src={report.image} alt={report.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{report.name}</p>
                      <p className="text-xs text-slate-500 truncate">Reported by: {report.reportedBy}</p>
                    </div>
                  </div>
                </td>

                <td className="px-6 py-4">
                  <span style={reasonStyles[report.reason]} className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase">
                    {report.reason}
                  </span>
                </td>

                <td className="px-6 py-4">
                  <p className="text-sm text-slate-700">{report.date}</p>
                  <p className="text-xs text-slate-400">{report.time}</p>
                </td>

                <td className="px-4 py-4">
                  <div className="flex gap-2">
                    <button
                      style={{ backgroundColor: "#D97706", borderRadius: '0.375rem' }}
                      className="px-4 py-1.5 text-white text-xs font-bold shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                    >
                      Keep Recipe
                    </button>
                    <button
                      style={{ backgroundColor: "#F43F5E", borderRadius: '0.375rem' }}
                      className="px-4 py-1.5 text-white text-xs font-bold shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                    >
                      Remove
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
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
            <span className="material-symbols-outlined text-lg">chevron_left</span>
          </button>

          {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
            <button
              key={page}
              onClick={() => setCurrentPage(page)}
              style={{
                backgroundColor: currentPage === page ? '#1B4332' : '',
                color: currentPage === page ? 'white' : '#475569',
                borderRadius: '0.375rem',
              }}
              className="w-8 h-8 flex items-center justify-center text-xs font-medium transition-colors"
              onMouseEnter={(e) => {
                if (currentPage !== page) {
                  e.currentTarget.style.backgroundColor = '#d1fae5'
                  e.currentTarget.style.color = '#1B4332'
                }
              }}
              onMouseLeave={(e) => {
                if (currentPage !== page) {
                  e.currentTarget.style.backgroundColor = ''
                  e.currentTarget.style.color = '#475569'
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
            <span className="material-symbols-outlined text-lg">chevron_right</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default RecipeReports;