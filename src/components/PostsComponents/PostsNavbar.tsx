import React from "react";

const PostsNavbar: React.FC = () => {
  return (
    <div>
      <nav className="mt-4 w-full bg-[#EEF8F5] px-6 pt-4 flex items-center justify-between">
        <ul className="flex space-x-6">
          <li className="text-gray-700 hover:text-[#1B4332] hover:font-bold cursor-pointer">
            Pending Approval (12)
          </li>
          <li className="text-gray-700 hover:text-[#1B4332] hover:font-bold cursor-pointer">
            Accepted
          </li>
          <li className="text-gray-700 hover:text-[#1B4332] hover:font-bold cursor-pointer">
            Rejected
          </li>
        </ul>
      </nav>
      <hr className="border-gray-300 my-4" />
    </div>
  );
};

export default PostsNavbar;
