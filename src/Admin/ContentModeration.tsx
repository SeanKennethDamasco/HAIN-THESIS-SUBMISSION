import React, { useState } from "react";
import Footer from "../components/Footer";
import PostSearchBar from "../components/PostsComponents/PostSearchBard";
import PostsNavbar, {
  type PostView,
} from "../components/PostsComponents/PostsNavbar";
import PostCards from "../components/PostsComponents/PostCards";

const ContentModeration = () => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [activeView, setActiveView] = useState<PostView>("pending");

  return (
    <section className="flex flex-col h-screen bg-[#EEF8F5] overflow-hidden">
      {/* Header Section */}
      <header className="p-6 md:p-8 pb-0">
        <h1 className="text-2xl font-bold text-primary">Content Moderation</h1>
        <p className="text-secondary mt-1">
          Review and manage user-generated content for compliance and quality.
        </p>
      </header>

      <div className="px-6 md:px-8 mt-4">
        <PostSearchBar />
      </div>

      <div className="px-6 md:px-8 mt-2">
        <PostsNavbar activeView={activeView} onViewChange={setActiveView} />
      </div>

      <main className="flex flex-1 overflow-hidden p-6 md:p-8 gap-6">
        <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
          <div className="space-y-4">
            <PostCards
              activeView={activeView}
              onCardClick={() => setIsModalOpen(true)}
            />
          </div>
        </div>

        <aside className="hidden lg:flex w-80 flex-col bg-white rounded-xl shadow-sm border border-gray-100 p-5 sticky top-0 h-fit">
          <h2 className="font-bold text-lg text-primary mb-4">
            Other Useful Information
          </h2>
          <div className="text-sm text-secondary space-y-4">
            <div className="p-3 bg-gray-50 rounded-lg">
              <p className="font-semibold">Quick Stats</p>
              <p>Pending Today: 12</p>
            </div>
            <div className="p-3 bg-gray-50 rounded-lg">
              <p className="font-semibold">Moderation Tips</p>
              <ul className="list-disc ml-4 mt-2">
                <li>Check for recipe clarity</li>
                <li>Verify image quality</li>
              </ul>
            </div>
          </div>
        </aside>
      </main>

      <Footer />
    </section>
  );
};

export default ContentModeration;
