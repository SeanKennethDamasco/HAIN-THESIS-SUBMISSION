import type { CSSProperties, ReactNode } from "react";

export const DashboardMotionStyles = () => (
  <style>
    {`
      @keyframes dashboardFadeUp {
        from {
          opacity: 0;
          transform: translateY(10px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      @keyframes dashboardSoftPulse {
        0%, 100% {
          opacity: 0.58;
        }
        50% {
          opacity: 1;
        }
      }

      @keyframes dashboardDraw {
        from {
          stroke-dashoffset: 251.2;
        }
      }
    `}
  </style>
);

export const fadeUpStyle = (delayMs = 0): CSSProperties => ({
  animation: `dashboardFadeUp 360ms ease-out ${delayMs}ms both`,
});

interface SkeletonBlockProps {
  className?: string;
  style?: CSSProperties;
}

export const SkeletonBlock = ({ className = "", style }: SkeletonBlockProps) => (
  <div
    className={`rounded-md bg-slate-200 ${className}`}
    style={{
      animation: "dashboardSoftPulse 1.4s ease-in-out infinite",
      ...style,
    }}
  />
);

interface MotionPanelProps {
  children: ReactNode;
  className?: string;
  delayMs?: number;
  style?: CSSProperties;
  onClick?: () => void;
}

export const MotionPanel = ({
  children,
  className = "",
  delayMs = 0,
  style,
  onClick,
}: MotionPanelProps) => (
  <div
    className={className}
    style={{ ...fadeUpStyle(delayMs), ...style }}
    onClick={onClick}
  >
    {children}
  </div>
);
