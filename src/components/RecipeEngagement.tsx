import React from "react";

interface EngagementCategory {
  label: string;
  percentage: number;
  colorClass: string;
}

const categories: EngagementCategory[] = [
  { label: "Filipino Breakfast", percentage: 85, colorClass: "bg-primary" },
  {
    label: "Soups (Sinigang/Bulalo)",
    percentage: 65,
    colorClass: "bg-primary-accent",
  },
  { label: "Adobo Variations", percentage: 45, colorClass: "bg-secondary" },
  { label: "Vegetable Dishes", percentage: 30, colorClass: "bg-slate-400" },
];

const RecipeEngagement: React.FC = () => {
  return (
    <div className="bg-white rounded-xl p-6 border border-slate-200 shadow-sm">
      <div className="flex justify-between items-center mb-6">
        <div>
          <h3 className="text-lg font-bold text-primary">Recipe Engagement</h3>
          <p className="text-sm text-slate-500">
            Top categories by saves &amp; likes
          </p>
        </div>
      </div>
      <div className="space-y-4">
        {categories.map((cat) => (
          <div key={cat.label}>
            <div className="flex justify-between text-sm mb-1">
              <span className="font-medium text-slate-700">{cat.label}</span>
              <span className="text-slate-500">{cat.percentage}%</span>
            </div>
            <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full ${cat.colorClass} rounded-full`}
                style={{ width: `${cat.percentage}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default RecipeEngagement;
