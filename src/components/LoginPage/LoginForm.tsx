import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import axios from "axios";
import logo from "../../assets/hain_logo.png";

const LoginForm = () => {
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await axios.post(
        `${import.meta.env.VITE_API_URL}/api/login`,
        {
          email,
          password,
        },
        { timeout: 8000 },
      );
      login(res.data.token);
      navigate("/");
    } catch {
      setError("Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="p-15 flex-1 flex flex-col justify-center px-8 sm:px-12 md:px-16 lg:px-20 xl:px-24 relative">
      {loading && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div role="status">
            <svg
              aria-hidden="true"
              className="w-10 h-10 text-green-200 animate-spin fill-green-600"
              viewBox="0 0 100 101"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M100 50.5908C100 78.2051 77.6142 100.591 50 100.591C22.3858 100.591 0 78.2051 0 50.5908C0 22.9766 22.3858 0.59082 50 0.59082C77.6142 0.59082 100 22.9766 100 50.5908ZM9.08144 50.5908C9.08144 73.1895 27.4013 91.5094 50 91.5094C72.5987 91.5094 90.9186 73.1895 90.9186 50.5908C90.9186 27.9921 72.5987 9.67226 50 9.67226C27.4013 9.67226 9.08144 27.9921 9.08144 50.5908Z"
                fill="currentColor"
              />
              <path
                d="M93.9676 39.0409C96.393 38.4038 97.8624 35.9116 97.0079 33.5539C95.2932 28.8227 92.871 24.3692 89.8167 20.348C85.8452 15.1192 80.8826 10.7238 75.2124 7.41289C69.5422 4.10194 63.2754 1.94025 56.7698 1.05124C51.7666 0.367541 46.6976 0.446843 41.7345 1.27873C39.2613 1.69328 37.813 4.19778 38.4501 6.62326C39.0873 9.04874 41.5694 10.4717 44.0505 10.1071C47.8511 9.54855 51.7191 9.52689 55.5402 10.0491C60.8642 10.7766 65.9928 12.5457 70.6331 15.2552C75.2735 17.9648 79.3347 21.5619 82.5849 25.841C84.9175 28.9121 86.7997 32.2913 88.1811 35.8758C89.083 38.2158 91.5421 39.6781 93.9676 39.0409Z"
                fill="currentFill"
              />
            </svg>
            <span className="sr-only">Loading...</span>
          </div>
        </div>
      )}

      <div className="mb-10 text-center">
        <div className="mb-5 flex flex-col items-center">
          <img src={logo} alt="HAIN Logo" className="size-30 object-contain" />
        </div>
        <div className="flex flex-col lg:items-start">
          <h1 className="text-3xl font-bold text-slate-900 mt-2">HAIN Admin</h1>
          <p className="text-slate-500 text-sm mt-1">
            Recipe Community Management
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-1">
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="email"
          >
            Email Address
          </label>
          <div className="relative">
            <span
              className="material-icons absolute left-3 top-2.5 text-slate-400 text-lg"
              style={{ fontFamily: "Material Icons" }}
            >
              mail
            </span>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="admin@hain.ph"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="block w-full pl-10 pr-3 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#194132]/50 focus:border-[#194132] text-slate-900 placeholder-slate-400 text-sm transition-shadow shadow-sm"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="password"
          >
            Password
          </label>
          <div className="relative">
            <span
              className="material-icons absolute left-3 top-2.5 text-slate-400 text-lg"
              style={{ fontFamily: "Material Icons" }}
            >
              lock
            </span>
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#194132]/50 focus:border-[#194132] text-slate-900 placeholder-slate-400 text-sm transition-shadow shadow-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none"
            >
              <span
                className="material-icons text-lg"
                style={{ fontFamily: "Material Icons" }}
              >
                {showPassword ? "visibility_off" : "visibility"}
              </span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center">
            <input
              id="remember-me"
              name="remember-me"
              type="checkbox"
              className="h-4 w-4 text-[#194132] focus:ring-[#194132] border-slate-300 rounded cursor-pointer"
            />
            <label
              htmlFor="remember-me"
              className="ml-2 block text-sm text-slate-600 cursor-pointer select-none"
            >
              Remember me
            </label>
          </div>
          <div className="text-sm"></div>
        </div>

        {error && <p className="text-red-500 text-sm text-center">{error}</p>}

        <div>
          <button
            type="submit"
            disabled={loading}
            className="w-full flex justify-center py-3 px-4 border border-transparent rounded-lg shadow-sm text-sm font-semibold text-white bg-[#194132] hover:bg-[#359A6F] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#194132] transition-all transform active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? "Logging in..." : "Log In to Dashboard"}
          </button>
        </div>
      </form>

      <div className="mt-8 lg:hidden flex justify-center">
        <div className="text-xs text-slate-400 bg-slate-50 px-3 py-1 rounded-full border border-slate-100">
          Secure Admin Portal
        </div>
      </div>
    </div>
  );
};

export default LoginForm;
