import { Link } from "react-router-dom";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background-light px-6 text-slate-900">
      <section className="max-w-md text-center">
        <p className="text-sm font-bold uppercase tracking-[0.18em] text-primary">404</p>
        <h1 className="mt-3 text-3xl font-bold">This admin page does not exist.</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          Check the address or return to the dashboard.
        </p>
        <Link
          to="/"
          className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-white focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
        >
          Back to dashboard
        </Link>
      </section>
    </main>
  );
}
