import ReactDOM from "react-dom";

interface RecipeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApprove: () => void;
  onReject: () => void;
  post: {
    user: string;
    avatar: string;
    time: string;
    recipeTitle: string;
    description: string;
    details: string;
    recipeImage: string;
  };
}

const RecipeModal = ({
  isOpen,
  onClose,
  onApprove,
  onReject,
  post,
}: RecipeModalProps) => {
  if (!isOpen) return null;

  return ReactDOM.createPortal(
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
        onClick={onClose}
      />

      {/* Modal */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
          {/* Header */}
          <div className="relative">
            <img
              src={post.recipeImage}
              alt={post.recipeTitle}
              className="w-full h-56 object-cover rounded-t-2xl"
            />
            <button
              onClick={onClose}
              className="absolute top-4 right-4 bg-white rounded-full p-1 shadow-md hover:bg-slate-100 transition-colors"
            >
              <span className="material-icons text-slate-600">close</span>
            </button>
          </div>

          {/* Content */}
          <div className="p-6">
            {/* Title + Author */}
            <h2 className="text-2xl font-bold text-primary mb-2">
              {post.recipeTitle}
            </h2>
            <div className="flex items-center gap-2 mb-6">
              <img
                src={post.avatar}
                alt={post.user}
                className="w-6 h-6 rounded-full object-cover"
              />
              <span className="text-sm font-medium text-slate-700">
                {post.user}
              </span>
              <span className="text-slate-400 text-xs">
                • Submitted {post.time}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Left — Description */}
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                  Description
                </p>
                <p className="text-sm text-slate-600 leading-relaxed mb-6">
                  {post.details}
                </p>

                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
                  — Step-by-Step Instructions
                </p>
                <ol className="space-y-4">
                  {[
                    "Clean the squid thoroughly under running water. Carefully remove the plastic-like cartilage and the beak.",
                    "Sauté the garlic, onions, and ginger in a large wok or pan until the onions are translucent.",
                    "Add the squid to the pan and cook for 2-3 minutes. Avoid overcooking at this stage.",
                    "Pour in the soy sauce and vinegar. Allow it to simmer without stirring for 2 minutes.",
                  ].map((step, idx) => (
                    <li key={idx} className="flex gap-3">
                      <span
                        className="w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: "#1B4332" }}
                      >
                        {idx + 1}
                      </span>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        {step}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Right — Ingredients */}
              <div>
                <div className="bg-[#EEF8F5] rounded-xl p-5">
                  <h3 className="text-sm font-bold text-primary mb-4 flex items-center gap-2">
                    <span className="material-icons text-base">
                      lunch_dining
                    </span>
                    Ingredients
                  </h3>
                  <ul className="space-y-2">
                    {[
                      "500g fresh squid, cleaned",
                      "1/2 cup soy sauce",
                      "1/3 cup cane vinegar",
                      "1 head garlic, minced",
                      "1 medium onion, chopped",
                      "1 thumb-sized ginger, julienned",
                      "2 pieces dried bay leaves",
                      "1 tsp whole black peppercorns",
                    ].map((ingredient, idx) => (
                      <li
                        key={idx}
                        className="flex items-center gap-2 text-sm text-slate-700"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />
                        {ingredient}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 pt-4 border-t border-slate-200 flex justify-between text-xs text-slate-500">
                    <span>Prep: 15 mins</span>
                    <span>Cook: 20 mins</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="px-6 pb-6 flex gap-3">
            <button
              onClick={onApprove}
              className="flex-1 py-3 px-6 bg-primary text-white font-semibold rounded-xl hover:bg-emerald-950 transition-all flex items-center justify-center gap-2"
            >
              <span className="material-icons text-base">check_circle</span>
              Approve Recipe
            </button>
            <button
              onClick={onReject}
              className="flex-1 py-3 px-6 bg-slate-100 text-red-500 font-semibold rounded-xl hover:bg-red-50 transition-all flex items-center justify-center gap-2 border border-slate-200"
            >
              <span className="material-icons text-base">cancel</span>
              Reject Submission
            </button>
          </div>
        </div>
      </div>
    </>,
    document.getElementById("portal")!,
  );
};

export default RecipeModal;
