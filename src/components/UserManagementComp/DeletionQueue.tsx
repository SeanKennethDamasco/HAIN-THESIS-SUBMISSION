import React from "react";

interface DeletionEntry {
  id: string;
  username: string;
  userId: string;
  requestDate: string;
  daysRemaining: number;
  totalDays: number;
}

const DELETION_QUEUE: DeletionEntry[] = [
  {
    id: "1",
    username: "mark_smith_99",
    userId: "ID: #88210-A",
    requestDate: "Requested Feb 15, 2026",
    daysRemaining: 12,
    totalDays: 30,
  },
  {
    id: "2",
    username: "cookmaster_lucas",
    userId: "ID: #99102-C",
    requestDate: "Requested Feb 24, 2026",
    daysRemaining: 28,
    totalDays: 30,
  },
  {
    id: "3",
    username: "jenna_cook",
    userId: "ID: #77441-B",
    requestDate: "Requested Mar 01, 2026",
    daysRemaining: 7,
    totalDays: 30,
  },
];

export default function DeletionQueue() {
  return (
    <section className="mt-8">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-slate-400">
            delete
          </span>
          <h3 className="text-base font-semibold text-slate-800">
            30-Day Deletion Queue
          </h3>
        </div>
        <span className="text-xs text-slate-500 font-medium bg-slate-100 px-2 py-1 rounded">
          {DELETION_QUEUE.length} pending
        </span>
      </div>

      <div className="bg-white rounded-2xl  shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <tbody className="divide-y divide-slate-800/50">
              {DELETION_QUEUE.map((entry) => {
                const progressPercent =
                  (entry.daysRemaining / entry.totalDays) * 100;

                let progressColor = "bg-green-500";
                let textColor = "text-green-500";

                if (entry.daysRemaining <= 7) {
                  progressColor = "bg-red-500";
                  textColor = "text-red-500";
                } else if (entry.daysRemaining <= 15) {
                  progressColor = "bg-orange-500";
                  textColor = "text-orange-500";
                }

                return (
                  <tr
                    key={entry.id}
                    className="hover:bg-white/5 transition-colors"
                  >
                    <td className="px-6 py-5">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center border border-slate-700">
                          <span className="material-symbols-outlined text-slate-500 text-xl">
                            person
                          </span>
                        </div>
                        <div>
                          <p className="text-sm font-bold text-slate-200">
                            {entry.username}
                          </p>
                          <p className="text-[11px] text-slate-500 font-medium">
                            {entry.userId}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-5">
                      <div className="flex flex-col gap-2">
                        <p className="text-[11px] text-slate-500 font-medium">
                          {entry.requestDate}
                        </p>
                        <div className="flex items-center gap-3">
                          <div className="flex-1 bg-slate-800 h-1.5 rounded-full overflow-hidden w-48">
                            <div
                              className={`${progressColor} h-full rounded-full transition-all duration-500`}
                              style={{ width: `${progressPercent}%` }}
                            />
                          </div>
                          <span
                            className={`text-[11px] font-bold ${textColor}`}
                          >
                            {entry.daysRemaining} days left
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="px-6 py-5 text-right">
                      <button className="px-4 py-2 text-xs font-bold text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 rounded-lg transition-all">
                        Cancel Deletion
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
