import React from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import ReactDOM from "react-dom";

interface LogoutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const LogoutModal: React.FC<LogoutModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { logout } = useAuth();

  const handleLogout = () => {
    logout();
    onClose();
    navigate("/login");
  };

  return ReactDOM.createPortal(
    <>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={onClose}
          />

          {/* Modal Card */}
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-sm p-10 text-center border border-slate-100 z-10">
            {/* Close button */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-1 hover:bg-slate-100 rounded-full transition-colors"
            >
              <span className="material-icons text-slate-400">close</span>
            </button>

            {/* Avatar */}
            <div className="relative w-24 h-24 mx-auto mb-5">
              <img
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuBFlQZ8ylBDHm6mAmZJ3FtJv9RdA_FhSUXAsmlEHdHPbFhNlTSB2CWQoOPognpQOx-S8vk-oIBsBGJ99uvNa2SFuQyQo6snvMmm0tORMQr46X2ZaBdJC5dQbIdqK5DFrBqiqKy_2_j9KUZv4IxbnIh9jGZsgVJylugoi0mBpBZJqbXeaWJGSur9KFQCi0WxkPCkehpNeqBKEt6tx4olOC1ePmmDYQ4KdwkyCrsGhtyfr1OCVCgJGgHO8SbgvizYTeGcL013uz9iSw"
                alt="Admin Avatar"
                className="w-full h-full rounded-full object-cover border-4 border-primary/10 shadow-lg"
              />
              <div className="absolute bottom-1 right-1 bg-green-500 w-5 h-5 rounded-full border-4 border-white"></div>
            </div>

            {/* Name & Email */}
            <h2 className="text-xl font-bold text-primary mb-1">Admin User</h2>
            <p className="text-slate-400 text-sm mb-8">admin@hain.ph</p>

            {/* Buttons */}
            <div className="flex flex-col gap-3">
              <button
                onClick={onClose}
                className="w-full py-3 px-6 bg-primary hover:bg-primary/90 text-white rounded-xl font-semibold transition-all shadow-md shadow-primary/10"
              >
                View Full Profile
              </button>
              <button
                onClick={handleLogout}
                className="w-full py-3 px-6 bg-transparent border-2 border-slate-200 hover:border-red-300 hover:bg-red-50 text-red-500 rounded-xl font-semibold transition-all"
              >
                Log Out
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
                    System Administrator
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-widest mb-1">
                    Last Login
                  </p>
                  <p className="text-sm font-semibold text-primary">
                    Today, 09:42 AM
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
