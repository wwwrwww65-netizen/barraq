export default function MarketerLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-14 space-y-8"
    >
      <div className="flex flex-col items-center gap-3">
        <div className="h-9 w-72 sm:w-96 rounded-2xl ms-skeleton" />
        <div className="h-4 w-64 sm:w-80 rounded-xl ms-skeleton" />
      </div>
      <div className="flex justify-center gap-3">
        <div className="h-10 w-44 rounded-xl ms-skeleton" />
        <div className="h-10 w-44 rounded-xl ms-skeleton" />
      </div>
      <div className="rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0B1026] p-6 sm:p-8 space-y-5 shadow-sm">
        <div className="h-6 w-52 rounded-xl ms-skeleton" />
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-11 rounded-xl ms-skeleton" />
          ))}
        </div>
        <div className="h-12 w-full rounded-xl ms-skeleton" />
        <div className="h-11 w-56 rounded-xl ms-skeleton" />
      </div>
    </div>
  );
}
