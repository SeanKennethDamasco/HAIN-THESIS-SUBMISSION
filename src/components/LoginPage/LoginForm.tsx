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
    <div className="p-15 flex-1 flex flex-col justify-center px-8 sm:px-12 md:px-16 lg:px-20 xl:px-24">
      {/* Header */}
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

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Email */}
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

        {/* Password */}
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

        {/* Remember me + Forgot password */}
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
          <div className="text-sm">
            <a
              href="#"
              className="font-medium text-[#194132] hover:text-[#d84004] transition-colors"
            >
              Forgot password?
            </a>
          </div>
        </div>

        {/* Error message */}
        {error && <p className="text-red-500 text-sm text-center">{error}</p>}

        {/* Submit */}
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

      {/* Mobile badge */}
      <div className="mt-8 lg:hidden flex justify-center">
        <div className="text-xs text-slate-400 bg-slate-50 px-3 py-1 rounded-full border border-slate-100">
          Secure Admin Portal
        </div>
      </div>
    </div>
  );
};

export default LoginForm;
