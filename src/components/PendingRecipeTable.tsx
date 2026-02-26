import React, { useState } from "react";

interface PendingRecipe {
  id: number;
  name: string;
  imgSrc: string;
  imgAlt: string;
  author: string;
  category: string;
  submitted: string;
  status: "Pending" | "Approved" | "Rejected";
}

const pendingRecipes: PendingRecipe[] = [
  {
    id: 1,
    name: "Classic Fried Chicken",
    imgSrc:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuC-PFPsLSzPMxWGuQY_l_jRYs52KeWgIT_H00srzE8CYxs8h30F4sQ7Fmhb0k6G4P1jbyK8KFiW_Me8JNvzitJf6ZjP-wYJFEMhXS86Guf_4t7uM4osjEQK4r4CC_z-YH-vPir1A52uwlG4d1OZ22FSTfl-LSXK6RgteypUovnXEm1iLQdwp_QTSOI-WgeYAg8fgaGmGfRVdrFRHBVSsUfbvQcXaaEmXQzsvDicxJsVjQCqhlc5VAHGfa62MGsiKNhReJ7_XL0qDA",
    imgAlt: "Deep fried chicken drumsticks",
    author: "Elena G.",
    category: "Dinner",
    submitted: "Oct 24, 2023",
    status: "Pending",
  },
  {
    id: 2,
    name: "Spicy Tofu Sisig",
    imgSrc:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuDqAo1Gatw5O6mj709B3pSLDnRBx3AqIBdf84jydd9mF1IowIX0pw_nxiIN1VSgwUxN6CkCS_gqIxsuegZYdtSp2hNs3sLprvR7ll__jebBDjtTREl6SYxvbA-8jD61VIj8t5qFIPL_fXKnm7oAR0cJW-geCipDnj7pJe0WNXfdeoo8CMi0SsbtCW6ci5h5O2Bc_kurZXianm-tfTLMt0fuH9cnkcPsK91thBrcjQXqPBQxHnd3fQ3LSL_IE5631XYTxABE62dN3A",
    imgAlt: "Tofu salad bowl",
    author: "Marco P.",
    category: "Vegan",
    submitted: "Oct 23, 2023",
    status: "Pending",
  },
  {
    id: 3,
    name: "Authentic Bicol Laing",
    imgSrc:
      "https://lh3.googleusercontent.com/aida-public/AB6AXuCD0iD2zf_46M1mTqDR5g7GkF0zB4v6wgtjdeCZ82ZVWSWL81co-4v8LoHlhq8igaPQYNtw1BTTcugfgWKA1MItB6u9MEF-n0yyRK0e9eJJFW2tyvuG4j2gGqGKO3JNW0vVBh4EBCnbopPUmUy5_T3vt0bhfnq41xKIofr90k8umTCo5j5uaiHV1JwSXjQHOY0kdqfXZA1fUMNWj4TdgNt1vxcOlc8ElJaqhBtHznoJqGpzd0_8KY45XZOCc-8jQGsssE0AuvArGA",
    imgAlt: "Bowl of vegetable salad",
    author: "Rosa D.",
    category: "Lunch",
    submitted: "Oct 23, 2023",
    status: "Pending",
  },
];

const PendingRecipesTable: React.FC = () => {
  const [filter, setFilter] = useState("");

  const filtered = pendingRecipes.filter((r) =>
    r.name.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="mt-6 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="p-6 border-b border-slate-100 dark:border-slate-700 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <h3 className="text-lg font-bold text-primary dark:text-white">
          Pending Recipes Review
        </h3>
        <div className="flex gap-2">
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter recipes..."
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded text-sm focus:ring-1 focus:ring-primary outline-none"
          />
          <button className="bg-primary/10 text-primary px-3 py-1.5 rounded text-sm font-medium hover:bg-primary/20">
            Filter
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-slate-700/50 text-slate-500">
            <tr>
              <th className="px-6 py-4 font-medium">Recipe Name</th>
              <th className="px-6 py-4 font-medium">Author</th>
              <th className="px-6 py-4 font-medium">Category</th>
              <th className="px-6 py-4 font-medium">Submitted</th>
              <th className="px-6 py-4 font-medium">Status</th>
              <th className="px-6 py-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {filtered.map((recipe) => (
              <tr
                key={recipe.id}
                className="hover:bg-slate-50 dark:hover:bg-slate-700/30 transition-colors"
              >
                <td className="px-6 py-4 font-medium text-slate-900 dark:text-white">
                  <div className="flex items-center gap-3">
                    <img
                      src={recipe.imgSrc}
                      alt={recipe.imgAlt}
                      className="w-8 h-8 rounded object-cover"
                    />
                    {recipe.name}
                  </div>
                </td>
                <td className="px-6 py-4 text-slate-600 dark:text-slate-300">
                  {recipe.author}
                </td>
                <td className="px-6 py-4 text-slate-600 dark:text-slate-300">
                  {recipe.category}
                </td>
                <td className="px-6 py-4 text-slate-500">{recipe.submitted}</td>
                <td className="px-6 py-4">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
                    {recipe.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-right">
                  <button className="text-primary hover:text-primary/80 font-medium text-xs">
                    Review
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex justify-center">
        <button className="text-xs text-slate-500 hover:text-primary font-medium flex items-center gap-1">
          Show all pending recipes
          <span className="material-icons text-xs">arrow_forward</span>
        </button>
      </div>
    </div>
  );
};

export default PendingRecipesTable;
