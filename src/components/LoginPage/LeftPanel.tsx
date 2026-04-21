const LeftPanel = () => {
  return (
    <div
      className="hidden lg:flex lg:w-[60%] bg-gradient-to-br from-[#1B4332] to-[#1B4332] relative items-center justify-center overflow-hidden"
      style={{ animation: "loginPanelIn 360ms ease-out both" }}
    >
      {/* Banig pattern overlay */}
      <div
        className="absolute inset-0 opacity-20"
        style={{
          backgroundImage: `
            linear-gradient(135deg, rgba(255,255,255,0.1) 25%, transparent 25%),
            linear-gradient(225deg, rgba(255,255,255,0.1) 25%, transparent 25%),
            linear-gradient(45deg, rgba(255,255,255,0.1) 25%, transparent 25%),
            linear-gradient(315deg, rgba(255,255,255,0.1) 25%, transparent 25%)
          `,
          backgroundPosition: "20px 0, 20px 0, 0 0, 0 0",
          backgroundSize: "40px 40px",
          backgroundRepeat: "repeat",
        }}
      />

      {/* Glow blobs */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-white/20 rounded-full blur-[100px]" />
      <div className="absolute bottom-1/4 right-1/4 w-80 h-80 bg-amber-300/20 rounded-full blur-[80px]" />

      {/* Content card */}
      <div className="relative z-10 p-12 max-w-2xl text-center">
        <div className="bg-white/10 backdrop-blur-sm border border-white/20 rounded-3xl p-12 shadow-2xl shadow-orange-900/20">
          {/* Illustration */}
          <div className="mb-8 relative h-64 flex items-center justify-center">
            <div className="relative">
              {/* Pot body */}
              <div className="w-48 h-32 bg-[#8B4513] rounded-b-[4rem] relative shadow-lg mx-auto z-10">
                <div className="absolute top-0 w-full h-4 bg-[#6F360E]" />
              </div>

              {/* Pot lid */}
              <div className="w-40 h-12 bg-[#A0522D] rounded-t-full mx-auto -mb-1 relative z-20 shadow-md flex justify-center items-start pt-1">
                <div className="w-6 h-6 bg-[#6F360E] rounded-full -mt-3 shadow-sm" />
              </div>

              {/* Steam lines */}
              <div className="absolute -top-16 left-1/2 -translate-x-1/2 flex gap-3 opacity-60">
                <div className="w-2 h-12 bg-white rounded-full blur-sm animate-pulse" />
                <div className="w-2 h-16 bg-white rounded-full blur-sm animate-pulse delay-75" />
                <div className="w-2 h-10 bg-white rounded-full blur-sm animate-pulse delay-150" />
              </div>

              {/* Decorative icons using Unicode / emoji fallbacks */}
              <span
                className="material-icons text-green-700 absolute -right-8 bottom-0 text-5xl drop-shadow-lg rotate-12 z-0"
                style={{ fontFamily: "Material Icons" }}
              >
                eco
              </span>
              <span
                className="material-icons text-red-600 absolute -left-6 bottom-4 text-4xl drop-shadow-lg -rotate-12 z-0"
                style={{ fontFamily: "Material Icons" }}
              >
                local_fire_department
              </span>
            </div>
          </div>

          <h2 className="text-4xl font-bold text-white mb-2">Taste of Tradition</h2>
          <p className="text-white/80 text-md font-light">
            Managing the community that keeps Filipino culinary heritage alive.
          </p>
        </div>
      </div>
    </div>
  );
};

export default LeftPanel;
