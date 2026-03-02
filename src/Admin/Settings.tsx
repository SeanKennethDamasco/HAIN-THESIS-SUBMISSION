import React from "react";
import Footer from "../components/Footer";

const Settings = () => {
  return (
    <section>
      <main className=" flex flex-col bg-[#EEF8F5] h-full overflow-hidden relative">
        <div className="flex-1 overflow-y-auto p-6 md:p-8">
          <div className="flex justify-between items-end mb-8">
            <div>
              <h1 className="text-2xl font-bold text-primary">Settings</h1>
              <p className="text-secondary mt-1">
                Configure system preferences, manage integrations, and customize
                your dashboard experience.
              </p>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </section>
  );
};

export default Settings;
