import LeftPanel from "../components/LoginPage/LeftPanel";
import LoginForm from "../components/LoginPage/LoginForm";
import Footer from "../components/LoginPage/Footer";

const Login = () => {
  return (
    <div className="bg-white font-sans text-slate-800 h-screen w-full overflow-hidden flex">
      <style>
        {`
          @keyframes loginPanelIn {
            from {
              opacity: 0;
              transform: translateX(-18px);
            }
            to {
              opacity: 1;
              transform: translateX(0);
            }
          }

          @keyframes loginFormIn {
            from {
              opacity: 0;
            }
            to {
              opacity: 1;
            }
          }
        `}
      </style>
      <LeftPanel />

      <div
        className="w-full lg:w-[40%] bg-white flex flex-col h-full relative z-20 shadow-2xl shadow-slate-200"
        style={{ animation: "loginFormIn 360ms ease-out 80ms both" }}
      >
        <LoginForm />
        <Footer />
      </div>
    </div>
  );
};

export default Login;
