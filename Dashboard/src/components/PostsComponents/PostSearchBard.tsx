import React from "react";

interface PostSearchBarProps {
  search: string;
  onSearchChange: (value: string) => void;
}

const PostSearchBar: React.FC<PostSearchBarProps> = ({
  search,
  onSearchChange,
}) => {
  return (
    <div className="flex items-center gap-3 bg-white px-4 py-2.5 rounded-xl shadow-sm border border-gray-100 transition-all duration-200 focus-within:border-primary/40 focus-within:shadow-md">
      <span className="material-icons text-gray-400 text-[20px] flex-shrink-0">search</span>
      <input
        type="text"
        placeholder="Search posts, recipes, or authors..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        className="flex-1 text-sm text-gray-700 bg-transparent outline-none placeholder-gray-400"
      />
    </div>
  );
};

export default PostSearchBar;
