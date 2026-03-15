import { useState } from "react";

interface PostReport {
  id: number;
  author: string;
  avatar: string;
  thumbnail: string;
  title: string;
  subtitle: string;
  reason: "Harassment" | "Spam" | "Copyright" | "Misinformation" | "Offensive";
  timestamp: string;
}

const reasonStyles: Record<PostReport["reason"], React.CSSProperties> = {
  Harassment: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  Spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  Copyright: { backgroundColor: "#f1f5f9", color: "#475569" },
  Misinformation: { backgroundColor: "#fef9c3", color: "#854d0e" },
  Offensive: { backgroundColor: "#f3e8ff", color: "#7e22ce" },
};

const mockData: PostReport[] = [
  {
    id: 1,
    author: "Marco Rivera",
    avatar:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuD2QknxqKOHek6vjk74Jt8S0tDbH3uAAhNTY--66ZfWXPR-ZhZKv2s43WkcMDe1Tz-v_sW8-JUzmgoSXgacV-VSM7DhKhziNJMcyUOHuubxmRSF5-U9kWdzVYHBGZIUfUhTK36TrhmmzFl3qAtono1e_Q4LH_9w_YoLUA6wzzq7PN71Acc5Mjq6BBdoqhm8R_WtQoOToYcpOALved0T1JbDKx_xenYYPP2dlhKlczx4eFsPNub6Xb1CAuTBUqWkbgCdWRhUk4SDAw",
    thumbnail:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuBjHfJaXVPkyl3lYL8vtoTaxzBGxqlzHfXxNLJmK2MCiY8_NjpK2x1J0JUyaic32vdyZ-CX8gZK5iP8Clh0uHzHRYzob6Go8IH7H7kVonWCYDaL9k1UJ81K4Weh6miDRRQR6B9JPTts0wF139eomXVGNB18-gIRYDwS1IlzwDmRkdc9l-s9T-qyDxgk-mji-1ztMpDFCvpBvFRQ6JhyezLmrwq0NrfDV9-CVt-k-qxuiHyrf0UlP4nviPNBES366-VRnxmyE4remA",
    title: "Spicy Adobo Chicken Platter",
    subtitle: "Posted in Foodies Group",
    reason: "Harassment",
    timestamp: "Feb 28, 14:22",
  },
  {
    id: 2,
    author: "Elena Santos",
    avatar:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuB8PzobzHtXC1DKE177y-aqytUYgts0NyLhzMzHlQp6bJ9gELbC0Iz47SQ95td6voBx89xY8_HHWRQLp0IwZ9sI6I7saDCzOdTBWGd85FCREePIK6RubS-lmCmjIR0ymCW104fdJRfL9wp-3wITCwIh4cBW8pB-stuPF5fxRG0dt857lxZr_AY7NMVMvENpizQ1rQsX8_Uj_3lg4XzdRWm-RMLscL8biSdBOM8KXYEugjAAZs1HcC7FV1oJkmhqrk1bjaEwxO6icQ",
    thumbnail:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuBdpalI5YaaN6d_ddNVDHrZMJsa-UXPHXDBwDk6Wnts5mwKeE-vVLu2jklpj2pj8nSHAFmeJdUo5R1MlToOScnKu-llgdfDFj9QqSiyjyyD3Hv_MtHT-zc_RCIk7ztwFMuU1eI1W-XNVmsuJCfg1bUGqEtDba74XbJ_rnbnXLcFuaKzHYnHoIT05f50vpJNVkmQslX2p6d8m2V-94eab2wgD98Br_LRfpwqNz0kH6MPKLsgAOiRIMz-CMfuk6vqZ5JnwOgS7zlLsQ",
    title: "Hidden Garden Salad Review",
    subtitle: "Comment on Restaurant",
    reason: "Spam",
    timestamp: "Feb 28, 12:45",
  },
  {
    id: 3,
    author: "Julian Chen",
    avatar:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuCKlICFLQnp-98AS2Hhf63JWi0TpIXZjDRtLmkoegOMDF3064TRIiy90o6twX-ibk1Y07A14g1PT3-B8UjQUbjLDD1IXB79SEIJLwhSU5XP9nkea2YstYKI-AbJ72hxqSrKzJvLp2-evKZ6egafyMU-M_Ekd8rI1IJrW8HcHJUfob39edtwukxiYcEyNiqsvidkZ82uIpPx2L9u5ICc3uWQsxjAblOGKQ-enlPSwQEPYYQsB00ZX7_pekekv_5F6YGi_8FMU5IfsA",
    thumbnail:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuARfrEE5Mfto5Qj-l0RdVD8AqXDRF2_05DNya9EET0rhTu-ELo40Mq-aMy7IpuCE9DVtWfmTO-PiyQoMIu9xe4vu6S7zjys-DPJbTDuw-_h4e-XT6XpFEAnN1eIRicxiKo1Q64Md7xaMY_WNSZPAqT4OvTsQ0G_G1CMH6_T5HxqB8j4Kw1fkOxAUerhwdppEXbPIHVRPcOGdGuXvKGb9STRbAXrzklFyOdU9X8v2amuT0gd3n8BpcKvW3c8e7fHTpU1i09FCFme1g",
    title: "Authentic Sisig Secrets",
    subtitle: "Shared Recipe",
    reason: "Copyright",
    timestamp: "Feb 27, 21:10",
  },
];

const ITEMS_PER_PAGE = 3;

const PostReports = () => {
  const [currentPage, setCurrentPage] = useState(1);
  const totalPages = Math.ceil(mockData.length / ITEMS_PER_PAGE);
  const paginated = mockData.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Table */}
      <div className="overflow-x-auto w-full">
        <table
          className="text-left border-collapse table-auto"
          style={{ minWidth: "900px" }}
        >
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[150px]">
                Author
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[220px]">
                Reported Post
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[120px]">
                Reason
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[120px]">
                Timestamp
              </th>
              <th className="px-4 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider w-[380px] text-right">
                Moderation Toolkit
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginated.map((report) => (
              <tr
                key={report.id}
                className="hover:bg-slate-50/50 transition-colors"
              >
                {/* Author */}
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={report.avatar}
                      alt={report.author}
                      className="w-8 h-8 rounded-full border border-slate-200 object-cover"
                    />
                    <span className="text-sm font-semibold text-slate-700">
                      {report.author}
                    </span>
                  </div>
                </td>

                {/* Reported Post */}
                <td className="px-6 py-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded bg-slate-100 flex-shrink-0 overflow-hidden border border-slate-200">
                      <img
                        src={report.thumbnail}
                        alt={report.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-800 truncate">
                        {report.title}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {report.subtitle}
                      </p>
                    </div>
                  </div>
                </td>

                {/* Reason */}
                <td className="px-6 py-4">
                  <span
                    style={reasonStyles[report.reason]}
                    className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase"
                  >
                    {report.reason}
                  </span>
                </td>

                {/* Timestamp */}
                <td className="px-6 py-4 text-sm text-slate-500">
                  {report.timestamp}
                </td>

                {/* Actions */}
                <td className="px-4 py-4 min-w-[380px]">
                  <div className="flex justify-end gap-2">
                    <button
                      style={{ backgroundColor: "#f59e0b" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                    >
                      Warn
                    </button>
                    <button
                      style={{ backgroundColor: "#D97706" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                    >
                      Remove Content
                    </button>
                    <button
                      style={{ backgroundColor: "#E57373" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                    >
                      Temp. Suspend
                    </button>
                    <button
                      style={{ backgroundColor: "#E14B38" }}
                      className="px-3 py-1.5 text-white text-xs font-bold rounded shadow-sm whitespace-nowrap hover:opacity-90 transition-opacity"
                    >
                      Perm. Ban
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
            <span className="material-symbols-outlined text-lg">
              chevron_left
            </span>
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
            <span className="material-symbols-outlined text-lg">
              chevron_right
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default PostReports;
