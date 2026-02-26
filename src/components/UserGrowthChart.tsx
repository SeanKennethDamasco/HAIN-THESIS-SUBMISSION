import React from "react";

const UserGrowthChart: React.FC = () => {
  return (
    <div className="bg-white dark:bg-slate-800 rounded-xl p-6 border border-slate-200 dark:border-slate-700 shadow-sm">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h3 className="text-lg font-bold text-primary dark:text-white">
            User Growth
          </h3>
          <p className="text-sm text-slate-500">
            New registrations over last 30 days
          </p>
        </div>
        <select className="bg-slate-50 dark:bg-slate-700 border-none text-sm rounded-lg px-3 py-1.5 focus:ring-1 focus:ring-primary text-slate-600 dark:text-slate-300 cursor-pointer">
          <option>Last 30 Days</option>
          <option>Last 3 Months</option>
          <option>Last Year</option>
        </select>
      </div>

      <div className="h-64 w-full flex items-end gap-2 relative pl-8 pb-8">
        {/* Y-axis labels */}
        <div className="absolute left-0 top-0 bottom-8 w-6 flex flex-col justify-between text-xs text-slate-400 text-right pr-2">
          <span>1k</span>
          <span>750</span>
          <span>500</span>
          <span>250</span>
          <span>0</span>
        </div>

        {/* Grid lines */}
        <div className="absolute left-8 right-0 top-0 h-px bg-slate-100 dark:bg-slate-700/50" />
        <div className="absolute left-8 right-0 top-1/4 h-px bg-slate-100 dark:bg-slate-700/50" />
        <div className="absolute left-8 right-0 top-2/4 h-px bg-slate-100 dark:bg-slate-700/50" />
        <div className="absolute left-8 right-0 top-3/4 h-px bg-slate-100 dark:bg-slate-700/50" />
        <div className="absolute left-8 right-0 bottom-8 h-px bg-slate-200 dark:bg-slate-700" />

        {/* SVG Chart */}
        <svg
          className="absolute inset-0 h-full w-full pl-8 pb-8 pointer-events-none"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="gradient" x1="0%" x2="0%" y1="0%" y2="100%">
              <stop
                offset="0%"
                style={{ stopColor: "#1b4332", stopOpacity: 1 }}
              />
              <stop
                offset="100%"
                style={{ stopColor: "#1b4332", stopOpacity: 0 }}
              />
            </linearGradient>
          </defs>
          <path
            d="M0,200 C50,180 100,210 150,150 C200,100 250,120 300,80 C350,40 400,60 450,40 C500,20 550,30 600,10 L600,256 L0,256 Z"
            fill="url(#gradient)"
            opacity="0.1"
          />
          <path
            d="M0,200 C50,180 100,210 150,150 C200,100 250,120 300,80 C350,40 400,60 450,40 C500,20 550,30 600,10"
            fill="none"
            stroke="#1B4332"
            strokeWidth="3"
          />
        </svg>

        {/* X-axis labels */}
        <div className="absolute bottom-0 left-8 right-0 flex justify-between text-xs text-slate-400 pt-2">
          <span>Week 1</span>
          <span>Week 2</span>
          <span>Week 3</span>
          <span>Week 4</span>
        </div>
      </div>
    </div>
  );
};

export default UserGrowthChart;
