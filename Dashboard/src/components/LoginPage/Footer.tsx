const Footer = () => {
  return (
    <div className="py-6 border-t border-slate-100 bg-slate-50/50 px-8 text-center lg:text-left flex flex-col md:flex-row justify-between items-center text-xs text-slate-400">
      <p>Admin access only • STI College Novaliches 2026</p>
      <div className="mt-2 flex items-center gap-3 md:mt-0"><Link className="hover:text-slate-600 focus-visible:outline-none" to="/privacy">Privacy</Link><Link className="hover:text-slate-600 focus-visible:outline-none" to="/terms">Terms</Link><p className="font-mono">v1.0.0</p></div>
    </div>
  );
};

export default Footer;
import { Link } from "react-router-dom";
