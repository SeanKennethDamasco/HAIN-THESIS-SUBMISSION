import React from "react";

const UserTierChart: React.FC = () => {
  return (
    <div className="bg-white rounded-xl p-8 border border-slate-200 shadow-sm">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h3 className="text-lg font-bold text-primary">
            User Tier Distribution
          </h3>
          <p className="text-sm text-slate-500">Premium vs. Free Ratio</p>
        </div>
      </div>

      <div className="flex flex-col items-center justify-center">
        {/* Donut Chart */}
        <div className="relative w-48 h-48 mb-8">
          <svg
            className="w-full h-full transform -rotate-90"
            viewBox="0 0 100 100"
          >
            {/* Background circle */}
            <circle
              cx="50"
              cy="50"
              r="40"
              fill="transparent"
              stroke="currentColor"
              strokeWidth="12"
              className="text-secondary/10"
            />
            {/* Premium arc (30%) */}
            <circle
              cx="50"
              cy="50"
              r="40"
              fill="transparent"
              stroke="currentColor"
              strokeWidth="12"
              strokeDasharray="251.2"
              strokeDashoffset="175.84"
              strokeLinecap="round"
              className="text-primary-accent"
            />
          </svg>
          {/* Center label */}
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-2xl font-bold text-primary">30%</span>
            <span className="text-[10px] text-slate-500 font-medium">
              PREMIUM
            </span>
          </div>
        </div>

        {/* Legend */}
        <div className="grid grid-cols-2 gap-8 w-full max-w-xs">
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 rounded-full bg-primary-accent flex-shrink-0"></div>
            <div>
              <p className="text-xs text-slate-500 font-medium">Premium</p>
              <p className="text-lg font-bold text-primary">3,735</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 rounded-full bg-secondary/20 flex-shrink-0"></div>
            <div>
              <p className="text-xs text-slate-500 font-medium">Free</p>
              <p className="text-lg font-bold text-primary">8,715</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UserTierChart;
