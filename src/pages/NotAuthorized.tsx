const NotAuthorized = () => {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#EEF8F5] px-6">
      <div className="max-w-md rounded-lg border border-slate-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
          <span className="material-icons">lock</span>
        </div>
        <h1 className="mt-5 text-xl font-bold text-slate-900">Not authorized</h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Your admin role does not have access to this area.
        </p>
      </div>
    </div>
  );
};

export default NotAuthorized;
