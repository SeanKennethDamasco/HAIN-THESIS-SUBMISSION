import LeftPanel from "../components/LoginPage/LeftPanel";
import LoginForm from "../components/LoginPage/LoginForm";
import Footer from "../components/LoginPage/Footer";

const Login = () => {
  return (
    <div className="bg-white font-sans text-slate-800 h-screen w-full overflow-hidden flex">
      {/* Left decorative panel */}
      <LeftPanel />

      {/* Right login panel */}
      <div className="w-full lg:w-[40%] bg-white flex flex-col h-full relative z-20 shadow-2xl shadow-slate-200">
        <LoginForm />
        <Footer />
      </div>
    </div>
  );
};

export default Login;
