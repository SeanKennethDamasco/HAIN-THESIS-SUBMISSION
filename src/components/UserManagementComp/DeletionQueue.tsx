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
    userId: "#88210-A",
    requestDate: "Feb 15, 2026",
    daysRemaining: 12,
    totalDays: 30,
  },
  {
    id: "2",
    username: "cookmaster_lucas",
    userId: "#99102-C",
    requestDate: "Feb 24, 2026",
    daysRemaining: 28,
    totalDays: 30,
  },
];

export default function DeletionQueue() {
  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <span className="material-icons text-red-500">auto_delete</span>
        <h3 className="text-lg font-bold text-[#1B4332]">
          30-Day Deletion Queue
        </h3>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-red-50/50 border-b border-slate-200">
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Account
                </th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Request Date
                </th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Time Remaining
                </th>
                <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider text-right">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {DELETION_QUEUE.map((entry) => {
                const progressPercent = Math.round(
                  (entry.daysRemaining / entry.totalDays) * 100
                );
                return (
                  <tr key={entry.id}>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center">
                          <span className="material-icons text-slate-400 text-sm">
                            person
                          </span>
                        </div>
                        <div>
                          <p className="text-sm font-medium text-slate-800">
                            {entry.username}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            ID: {entry.userId}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-slate-600">
                      {entry.requestDate}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="w-24 bg-slate-200 h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-red-500 h-full rounded-full"
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold text-red-600">
                          {entry.daysRemaining} Days
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button className="text-xs font-bold text-[#1B4332] hover:underline">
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