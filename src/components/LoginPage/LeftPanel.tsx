import { useEffect, useState } from "react";
import orHakimImage from "../../assets/carousel_or_hakim.jpg";
import alysonMcpheeImage from "../../assets/carousel_alyson_mcphee.jpg";
import jasonJarrachImage from "../../assets/carousel_jason_jarrach.jpg";
import douglasFehrImage from "../../assets/carousel_douglas_fehr.jpg";
import clayBanksImage from "../../assets/carousel_clay_banks.jpg";

const slides = [
  { src: orHakimImage, alt: "Traditional food served at the table" },
  { src: alysonMcpheeImage, alt: "Fresh ingredients prepared for cooking" },
  { src: jasonJarrachImage, alt: "Shared meal and Filipino food" },
  { src: douglasFehrImage, alt: "Warm cooking and dining scene" },
  { src: clayBanksImage, alt: "Fresh produce and kitchen preparation" },
];

const SLIDE_INTERVAL_MS = 5000;

const LeftPanel = () => {
  const [activeSlide, setActiveSlide] = useState(0);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setActiveSlide((current) => (current + 1) % slides.length);
    }, SLIDE_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, []);

  return (
    <div
      className="relative hidden overflow-hidden lg:flex lg:w-[60%]"
      style={{ animation: "loginPanelIn 360ms ease-out both" }}
    >
      {slides.map((slide, index) => (
        <img
          key={slide.src}
          src={slide.src}
          alt={slide.alt}
          className={`absolute inset-0 h-full w-full object-cover transition-all duration-[1400ms] ease-in-out ${
            index === activeSlide
              ? "opacity-100 scale-100"
              : "opacity-0 scale-[1.035]"
          }`}
        />
      ))}
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-black/10" />
      <div className="relative z-10 mt-auto p-12 text-white">
        <h2 className="text-4xl font-bold">Taste of Tradition</h2>
        <p className="mt-2 max-w-xl text-md font-light text-white/85">
          Less preperation time, More Family Time
        </p>
        <div className="mt-7 flex gap-2">
          {slides.map((slide, index) => (
            <button
              key={slide.alt}
              type="button"
              aria-label={`Show slide ${index + 1}`}
              onClick={() => setActiveSlide(index)}
              className={`h-1.5 rounded-full transition-all duration-500 ${
                index === activeSlide ? "w-10 bg-white" : "w-3 bg-white/45"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default LeftPanel;
