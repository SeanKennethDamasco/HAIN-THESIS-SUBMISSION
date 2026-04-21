import React from "react";

interface RecipePost {
  post_metadata: {
    author_avatar: string;
    author_name: string;
    created_at: string;
  };
  content: {
    title: string;
    description: string;
    image_url?: string | null;
  };
  recipe_details: {
    cuisine: string;
    region: string;
    meal_type: string;
    course_type: string;
    food_category: string;
    cooking_time: string | number;
    servings: string | number;
    substitution?: string | null;
    instructions: string[];
    ingredients: string[];
    allergens: string[];
    dietary_tags: string[];
  };
}

interface PostDetailViewProps {
  post: RecipePost;
  onBack: () => void;
  onApprove: () => void;
  onReject: () => void;
}

const PostDetailView: React.FC<PostDetailViewProps> = ({
  post,
  onBack,
  onApprove,
  onReject,
}) => {
  const { post_metadata: meta, content, recipe_details: details } = post;

  return (
    <div className="flex flex-col bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Back */}
      <div className="px-6 pt-6 pb-2">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-sm text-slate-500 hover:text-primary transition-colors"
        >
          <span className="material-icons text-base">arrow_back</span>
          Back to list
        </button>
      </div>

      {/* Hero Image */}
      {content.image_url && (
        <div className="relative w-full h-64 overflow-hidden">
          <img
            src={content.image_url}
            alt={content.title}
            className="w-full h-full object-cover"
          />
        </div>
      )}

      <div className="p-6">
        {/* Title + Author */}
        <h1 className="text-2xl font-bold text-primary mb-2">{content.title}</h1>
        <div className="flex items-center gap-2 mb-2">
          <img
            src={meta.author_avatar}
            alt={meta.author_name}
            className="w-6 h-6 rounded-full object-cover"
          />
          <span className="text-sm font-medium text-slate-700">
            {meta.author_name}
          </span>
          <span className="text-slate-400 text-xs">
            · Submitted {new Date(meta.created_at).toLocaleDateString("en-PH", { month: "short", day: "numeric" })}
          </span>
        </div>

        {/* Meta Tags */}
        <div className="flex flex-wrap gap-2 mb-6">
          {[details.cuisine, details.region, details.meal_type, details.course_type, details.food_category].map((tag) => (
            <span key={tag} className="text-xs px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full">
              {tag}
            </span>
          ))}
          <span className="text-xs px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full flex items-center gap-1">
            <span className="material-icons text-[13px]">schedule</span>
            {details.cooking_time} min
          </span>
          <span className="text-xs px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full flex items-center gap-1">
            <span className="material-icons text-[13px]">restaurant</span>
            {details.servings} servings
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Left: Description + Steps */}
          <div>
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
              Description
            </p>
            <p className="text-sm text-slate-500 leading-relaxed mb-6">
              {content.description}
            </p>

            {details.substitution && (
              <div className="flex items-start gap-2 mb-6 p-3 bg-blue-50 rounded-lg">
                <span className="material-icons text-blue-400 text-[16px] mt-0.5">info</span>
                <p className="text-xs text-blue-700">{details.substitution}</p>
              </div>
            )}

            <div className="flex items-center gap-2 mb-4">
              <span className="inline-block w-6 border-t-2 border-slate-400" />
              <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Step-by-Step Instructions
              </p>
            </div>

            <ol className="list-decimal list-outside ml-4 space-y-4">
              {details.instructions.map((step, idx) => (
                <li key={idx} className="pl-2">
                  <p className="text-sm text-slate-600 leading-relaxed">{step}</p>
                </li>
              ))}
            </ol>
          </div>

          {/* Right: Ingredients + Tags */}
          <div className="space-y-4">
            <div className="bg-[#EEF8F5] rounded-xl p-5">
              <h3 className="text-sm font-bold text-primary mb-4 flex items-center gap-2">
                <span className="material-icons text-base">lunch_dining</span>
                Ingredients
              </h3>
              <ul className="space-y-2.5">
                {details.ingredients.map((ingredient, idx) => (
                  <li key={idx} className="flex items-center gap-2 text-sm text-slate-700">
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: "#1B4332" }} />
                    {ingredient}
                  </li>
                ))}
              </ul>
            </div>

            {/* Allergens */}
            {details.allergens.length > 0 && (
              <div className="p-4 bg-amber-50 rounded-xl border border-amber-100">
                <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5 mb-2">
                  <span className="material-icons text-[15px]">warning</span>
                  Allergens
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {details.allergens.map((a) => (
                    <span key={a} className="text-xs px-2.5 py-1 bg-amber-100 text-amber-800 rounded-full font-medium">
                      {a}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Dietary Tags */}
            {details.dietary_tags.length > 0 && (
              <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-100">
                <p className="text-xs font-semibold text-emerald-700 mb-2">Dietary Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {details.dietary_tags.map((tag) => (
                    <span key={tag} className="text-xs px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded-full font-medium">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-6 pb-6 flex gap-3">
        <button
          onClick={onApprove}
          className="flex-1 py-3 px-6 text-white font-semibold rounded-xl transition-all flex items-center justify-center gap-2"
          style={{ backgroundColor: "#1B4332" }}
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
  );
};

export default PostDetailView;
