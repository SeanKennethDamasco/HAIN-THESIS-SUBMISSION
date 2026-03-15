import React from "react";
import oscarImage from "../../assets/ProfilePictures/OscarPiastri.jpg";
import adobongPushit from "../../assets/Recipes/adobongpushit.jpg";
import georgeRussell from "../../assets/ProfilePictures/GeorgeRussell.jpg";
import longganisanghubad from "../../assets/Recipes/longganisanghubad.jpg";
import { type PostView } from "./PostsNavbar";

const posts = [
  {
    id: 1,
    user: "Oscar Piastri",
    avatar: oscarImage,
    time: "11h",
    recipeTitle: "Adobong Pusit",
    description: "My Favorite is Pusit and Gulay",
    details:
      "A classic Filipino squid stew cooked in its own ink, vinegar, soy sauce, and plenty of garlic. This recipe ensures a tender result...",
    recipeImage: adobongPushit,
    status: "pending",
  },
  {
    id: 2,
    user: "George Russell",
    avatar: georgeRussell,
    time: "Yesterday 4:26pm",
    recipeTitle: "Longganisang Hubad",
    description: "MY VERY FIRST TIME COOKING GUYS!!",
    details:
      "Longganisang Hubad is a Filipino dish that features ground pork seasoned with garlic, vinegar, and spices, cooked without casing for a flavorful and hearty meal.",
    recipeImage: longganisanghubad,
    status: "pending",
  },
];

const PostCards: React.FC<{
  activeView: PostView;
  onCardClick: () => void;
}> = ({ activeView, onCardClick }) => {
  const filteredPosts = posts.filter((post) => post.status === activeView);

  return (
    <section className="flex flex-col items-center gap-8 mb-8 w-full px-4">
      {filteredPosts.length === 0 ? (
        <div className="text-slate-400 text-sm py-12">No posts found.</div>
      ) : (
        filteredPosts.map((post) => (
          <article
            key={post.id}
            className="w-full max-w-4xl bg-white rounded-xl shadow-md overflow-hidden border border-gray-100"
          >
            <header className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img
                  src={post.avatar}
                  alt={`${post.user} Avatar`}
                  className="w-14 h-14 rounded-full object-cover shadow-sm"
                />
                <div>
                  <h3 className="text-xl font-bold text-primary">
                    {post.user}
                  </h3>
                  <time className="text-xs text-gray-500">{post.time}</time>
                </div>
              </div>
              <button
                aria-label="More options"
                className="text-gray-400 hover:text-gray-600"
              >
                <span className="material-icons">more_horiz</span>
              </button>
            </header>

            <div className="px-4 pb-4">
              <h2 className="text-2xl font-bold text-primary mb-1">
                {post.recipeTitle}
              </h2>
              <p className="text-xl text-gray-700 mb-2">{post.description}</p>
              <p className="text-sm text-gray-600 leading-relaxed line-clamp-2">
                {post.details}
              </p>
            </div>

            <figure
              className="relative bg-gray-100 cursor-pointer"
              onClick={() => {
                console.log("figure clicked!");
                onCardClick();
              }}
            >
              <img
                src={post.recipeImage}
                alt={post.recipeTitle}
                className="w-full h-80 object-cover object-center"
              />
            </figure>

            <footer className="p-4 flex gap-3 bg-white">
              <button className="flex-1 py-3 px-6 bg-primary text-white font-semibold rounded-lg hover:bg-emerald-950 transition-all active:scale-95">
                Approve
              </button>
              <button className="flex-1 py-3 px-6 bg-gray-200 text-gray-700 font-semibold rounded-lg hover:bg-gray-300 transition-all active:scale-95">
                Decline
              </button>
            </footer>
          </article>
        ))
      )}
    </section>
  );
};

export default PostCards;
