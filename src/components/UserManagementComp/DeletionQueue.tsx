interface DeletionEntry {
  id: string;
  username: string;
  userId: string;
  requestDate: string;
  daysRemaining: number;
  totalDays: number;
  email: string;
}

const DELETION_QUEUE: DeletionEntry[] = [
  {
    id: "1",
    username: "mark_smith_99",
    userId: "ID: #88210-A",
    email: "mark.smith@example.com",
    requestDate: "Feb 15, 2026",
    daysRemaining: 12,
    totalDays: 30,
  },
  {
    id: "2",
    username: "cookmaster_lucas",
    userId: "ID: #99102-C",
    email: "lucas.cooks@example.com",
    requestDate: "Feb 24, 2026",
    daysRemaining: 28,
    totalDays: 30,
  },
  {
    id: "3",
    username: "jenna_cook",
    userId: "ID: #77441-B",
    email: "jenna.c@example.com",
    requestDate: "Mar 01, 2026",
    daysRemaining: 7,
    totalDays: 30,
  },
];

export default function DeletionQueue() {
  return (
    <section className="mt-8 flex flex-col h-[500px]">
      {" "}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-slate-400">
            delete_sweep
          </span>
          <h3 className="text-base font-bold text-slate-800">
            30-Day Deletion Queue
          </h3>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-wider bg-red-100 text-red-600 px-2.5 py-1 rounded-full border border-red-200">
          {DELETION_QUEUE.length} Accounts Pending
        </span>
      </div>
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col flex-1">
        <div className="flex-1 overflow-x-auto overflow-y-auto scrollbar-thin relative">
          <table className="w-full text-left border-separate border-spacing-0">
            <thead>
              <tr className="bg-slate-50">
                <th className="sticky top-0 z-20 bg-slate-50 px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  User Account
                </th>
                <th className="sticky top-0 z-20 bg-slate-50 px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  Request Date
                </th>
                <th className="sticky top-0 z-20 bg-slate-50 px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200">
                  Grace Period Progress
                </th>
                <th className="sticky top-0 z-20 bg-slate-50 px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider border-b border-slate-200 text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {DELETION_QUEUE.map((entry) => {
                const progressPercent =
                  (entry.daysRemaining / entry.totalDays) * 100;

                let barColor = "bg-green-500";
                let statusBg = "bg-green-50 text-green-600 border-green-100";

                if (entry.daysRemaining <= 7) {
                  barColor = "bg-red-500";
                  statusBg = "bg-red-50 text-red-600 border-red-100";
                } else if (entry.daysRemaining <= 15) {
                  barColor = "bg-amber-500";
                  statusBg = "bg-amber-50 text-amber-600 border-amber-100";
                }

                return (
                  <tr
                    key={entry.id}
                    className="hover:bg-slate-50/50 transition-colors"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 font-bold text-sm border border-slate-200">
                          {entry.username[0].toUpperCase()}
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-800">
                            {entry.username}
                          </p>
                          <p className="text-xs text-slate-400">
                            {entry.email}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-slate-600">
                          {entry.requestDate}
                        </span>
                        <span className="text-[10px] text-slate-400 uppercase font-bold">
                          {entry.userId}
                        </span>
                      </div>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1.5 min-w-[200px]">
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-tight">
                          <span className={statusBg.split(" ")[1]}>
                            {entry.daysRemaining} Days Left
                          </span>
                          <span className="text-slate-400">
                            {progressPercent.toFixed(0)}%
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                          <div
                            className={`${barColor} h-full rounded-full transition-all duration-700`}
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-4 text-right">
                      <button className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 border border-slate-200 rounded transition-colors shadow-sm">
                        Restore Account
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200">
          <p className="text-[11px] text-slate-500 font-medium italic">
            * Accounts are permanently purged after the 30-day grace period.
          </p>
        </div>
      </div>
    </section>
  );
}
