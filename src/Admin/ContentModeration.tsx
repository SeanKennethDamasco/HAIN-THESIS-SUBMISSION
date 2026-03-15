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
    <section>
      <main className="flex flex-col bg-[#EEF8F5] h-full overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="flex flex-row justify-between items-end mb-8">
            <div>
              <h1 className="text-2xl font-bold text-primary">
                Content Moderation
              </h1>
              <p className="text-secondary mt-1">
                Review and manage user-generated content for compliance and
                quality.
              </p>
            </div>
          </div>
          <PostSearchBar />
          <PostsNavbar activeView={activeView} onViewChange={setActiveView} />
          <div className="mt-2">
            <PostCards
              activeView={activeView}
              onCardClick={() => setIsModalOpen(true)}
            />
          </div>
        </div>
      </main>
      <Footer />
    </section>
  );
};

export default ContentModeration;
