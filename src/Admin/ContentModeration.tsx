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
              <p className="font-semibold text-primary mb-1 text-xs uppercase tracking-wider">
                Quick Stats
              </p>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span>Pending Today:</span>
                  <span className="font-bold">12</span>
                </div>
                <div className="flex justify-between">
                  <span>Author Approval Rate:</span>
                  <span className="font-bold text-green-600">94%</span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-gray-50 rounded-lg">
              <p className="font-semibold text-primary mb-2 text-xs uppercase tracking-wider">
                5 Rules for Healthy Moderation
              </p>
              <ul className="space-y-3">
                <li className="text-[11px] leading-tight">
                  <span className="font-bold text-primary">
                    1. Visual Clarity:
                  </span>{" "}
                  Dapat malinaw ang recipe photo at hindi galing sa stock
                  images.
                </li>
                <li className="text-[11px] leading-tight">
                  <span className="font-bold text-primary">
                    2. Ingredient Match:
                  </span>{" "}
                  Siguraduhing lahat ng ingredients ay ginamit sa cooking steps.
                </li>
                <li className="text-[11px] leading-tight">
                  <span className="font-bold text-primary">
                    3. No Hate Speech:
                  </span>{" "}
                  I-reject ang posts na may offensive language o diskriminasyon.
                </li>
                <li className="text-[11px] leading-tight">
                  <span className="font-bold text-primary">
                    4. Safety First:
                  </span>{" "}
                  Check kung may handling instructions para sa seafood o raw
                  meat.
                </li>
                <li className="text-[11px] leading-tight">
                  <span className="font-bold text-primary">5. User Value:</span>{" "}
                  Siguraduhing makakatulong at de-kalidad ang recipe para sa
                  community.
                </li>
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
