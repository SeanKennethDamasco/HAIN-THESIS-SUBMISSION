import { Link, useLocation } from "react-router-dom";

const privacy = [
  ["Purpose", "This private portal is for authorized HAIN Techminds administrators to moderate content, support users, and operate the HAIN thesis project."],
  ["Information handled", "Admins may access account, profile, recipes, posts, comments, reports, pantry and meal-planning data, AI request records, and audit logs only as needed for their role."],
  ["Service providers", "HAIN uses Neon for database services, Cloudinary for images, Mistral AI and Pinecone for AI-enabled recipe features, and ElevenLabs when text-to-speech is used. Admins must not export or disclose user data outside approved work."],
  ["Security and retention", "Admin actions may be recorded in audit logs. Access is role-based. User-account deletion has a 30-day cancellation period; private account data is then deleted or scrubbed according to the application flow."],
  ["Contact and updates", "For privacy concerns, contact hainadmin@gmail.com. Material updates are announced in the portal with a revised effective date."],
];

const terms = [
  ["Authorized access only", "Use this portal only with an account assigned by HAIN Techminds. Do not share credentials, sessions, exports, screenshots, or user data."],
  ["Permitted use", "Use user data only for moderation, support, security, testing, or administration of HAIN. Thesis reports and presentations must use anonymized aggregate data; identifiable screenshots need separate permission."],
  ["Content moderation", "Admins may immediately hide or remove content and restrict access for serious safety, privacy, copyright, spam, fraud, or community-rule violations."],
  ["AI and public recipes", "Public recipe details and photos may support HAIN meal suggestions. When a recipe is deleted, it must be removed from future suggestions and the local dataset or vector index."],
  ["Accountability", "Misuse may lead to immediate removal of portal access and further action by the project team. These terms are governed by the laws of the Republic of the Philippines."],
];

export default function AdminLegal() {
  const isPrivacy = useLocation().pathname === "/privacy";
  const title = isPrivacy ? "Admin Privacy Notice" : "Admin Portal Terms";
  const items = isPrivacy ? privacy : terms;
  return <main className="min-h-screen bg-slate-50 text-slate-800 px-4 py-8 sm:px-6 lg:px-10">
    <div className="mx-auto max-w-3xl">
      <Link to="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:text-emerald-950 focus-visible:outline-none">
        Back to sign in
      </Link>
      <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <div className="border-b border-slate-100 pb-6">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800">HAIN Techminds · Internal</p><h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{title}</h1><p className="mt-2 text-sm text-slate-500">Effective September 14, 2026 · STI College Novaliches thesis project</p>
        </div>
        <div className="mt-7 space-y-7">{items.map(([heading, text]) => <article key={heading}><h2 className="text-base font-bold text-slate-900">{heading}</h2><p className="mt-2 text-sm leading-6 text-slate-600">{text}</p></article>)}</div>
        <p className="mt-8 border-t border-slate-100 pt-5 text-sm text-slate-500">Questions or requests: <a className="font-semibold text-emerald-800 hover:underline" href="mailto:hainadmin@gmail.com">hainadmin@gmail.com</a></p>
      </section>
    </div>
  </main>;
}
