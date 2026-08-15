import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom";
import { useAuth } from "../context/AuthContext";
import primaryLogo from "../assets/PrimaryLogoHain.png";

type AdminData = {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  middle_name?: string | null;
  role: string;
  profile_picture?: string | null;
  last_login?: string | null;
};

interface LogoutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const API_URL = import.meta.env.VITE_API_URL?.replace(/\/$/, "");

const LogoutModal: React.FC<LogoutModalProps> = ({ isOpen, onClose }) => {
  const { admin, token, logout } = useAuth();
  const [modalAdmin, setModalAdmin] = useState<AdminData | null>(admin);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isLeaving, setIsLeaving] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      setIsLeaving(false);
      setIsLoggingOut(false);
      return;
    }

    if (!shouldRender) return;

    setIsLeaving(true);
    const timeoutId = window.setTimeout(() => {
      setShouldRender(false);
      setIsLeaving(false);
    }, 220);

    return () => window.clearTimeout(timeoutId);
  }, [isOpen, shouldRender]);

  useEffect(() => {
    setModalAdmin(admin);
  }, [admin]);

  useEffect(() => {
    if (!isOpen || !token || !API_URL) return;

    const controller = new AbortController();

    const fetchAdmin = async () => {
      try {
        const response = await fetch(`${API_URL}/api/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
          signal: controller.signal,
        });

        if (!response.ok) return;

        const data = await response.json();
        if (data?.admin) {
          setModalAdmin(data.admin);
        }
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    };

    fetchAdmin();

    return () => controller.abort();
  }, [isOpen, token]);

  const displayAdmin = modalAdmin ?? admin;

  const fullName = displayAdmin
    ? `${displayAdmin.last_name}, ${displayAdmin.first_name}${displayAdmin.middle_name ? " " + displayAdmin.middle_name[0] + "." : ""}`
    : "Admin User";

  const lastLogin = displayAdmin?.last_login
    ? new Date(displayAdmin.last_login).toLocaleString("en-PH", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      })
    : "N/A";

  const handleClose = () => {
    if (isLoggingOut) return;
    setIsLeaving(true);
    window.setTimeout(onClose, 180);
  };

  const handleLogout = () => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setIsLeaving(true);
    window.setTimeout(async () => {
      await logout();
      onClose();
    }, 420);
  };

  return ReactDOM.createPortal(
    <>
      {shouldRender && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <style>
            {`
              @keyframes logoutBackdropIn {
                from {
                  opacity: 0;
                }
                to {
                  opacity: 1;
                }
              }

              @keyframes logoutBackdropOut {
                from {
                  opacity: 1;
                }
                to {
                  opacity: 0;
                }
              }

              @keyframes logoutModalIn {
                from {
                  opacity: 0;
                  transform: translateY(14px) scale(0.97);
                }
                to {
                  opacity: 1;
                  transform: translateY(0) scale(1);
                }
              }

              @keyframes logoutModalOut {
                from {
                  opacity: 1;
                  transform: translateY(0) scale(1);
                }
                to {
                  opacity: 0;
                  transform: translateY(10px) scale(0.98);
                }
              }

              @keyframes logoutAvatarPulse {
                0%, 100% {
                  transform: scale(1);
                  opacity: 1;
                }
                50% {
                  transform: scale(1.04);
                  opacity: 0.88;
                }
              }
            `}
          </style>
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={handleClose}
            style={{
              animation: isLeaving
                ? "logoutBackdropOut 180ms ease-in both"
                : "logoutBackdropIn 180ms ease-out both",
            }}
          />
          <div
            className="relative bg-white rounded-2xl shadow-xl w-full max-w-sm p-10 text-center border border-slate-100 z-10"
            style={{
              animation: isLeaving
                ? "logoutModalOut 200ms ease-in both"
                : "logoutModalIn 260ms cubic-bezier(0.16, 1, 0.3, 1) both",
            }}
          >
            <button
              onClick={handleClose}
              disabled={isLoggingOut}
              className="absolute top-4 right-4 p-1 hover:bg-slate-100 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="material-icons text-slate-400">close</span>
            </button>

            <div
              className="relative mx-auto mb-5 h-24 w-56"
              style={{
                animation: isLoggingOut
                  ? "logoutAvatarPulse 900ms ease-in-out infinite"
                  : undefined,
              }}
            >
              <img
                src={primaryLogo}
                alt="HAIN Logo"
                className="h-full w-full object-contain"
              />
            </div>

            <h2 className="text-xl font-bold text-primary mb-1">{fullName}</h2>
            <p className="text-slate-400 text-sm mb-8">{displayAdmin?.email}</p>

            <div className="flex flex-col gap-3">
              <button
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="w-full py-3 px-6 bg-transparent border-2 border-slate-200 hover:border-red-300 hover:bg-red-50 text-red-500 rounded-xl font-semibold transition-all duration-200 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-70"
              >
                {isLoggingOut ? "Logging out..." : "Log Out"}
              </button>
            </div>

            {/* Role & Last Login */}
            <div className="mt-8 pt-6 border-t border-slate-100">
              <div className="grid grid-cols-2 gap-4 text-left">
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-widest mb-1">
                    Role
                  </p>
                  <p className="text-sm font-semibold text-primary">
                    {displayAdmin?.role ?? "System Administrator"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-widest mb-1">
                    Last Login
                  </p>
                  <p className="text-sm font-semibold text-primary">
                    {lastLogin}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>,
    document.getElementById("portal")!,
  );
};

export default LogoutModal;
