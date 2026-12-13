export default function LocaleLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 space-y-10 animate-in fade-in duration-150"
    >
      {/* Top Centered Brand Spinner Badge */}
      <div className="flex flex-col items-center justify-center gap-4 pt-2">
        <div className="relative flex h-12 w-12 items-center justify-center">
          <span className="absolute inset-0 rounded-full border-2 border-purple-500/20 dark:border-cyan-400/20" />
          <span className="absolute inset-0 rounded-full border-2 border-transparent border-t-fuchsia-500 border-e-cyan-400 animate-spin" />
          <span className="h-2.5 w-2.5 rounded-full bg-gradient-to-tr from-fuchsia-500 to-cyan-400 shadow-sm shadow-cyan-400/50" />
        </div>
        <div className="h-8 w-3/4 max-w-lg rounded-2xl ms-skeleton" />
        <div className="h-4 w-1/2 max-w-sm rounded-xl ms-skeleton" />
      </div>

      {/* Shimmer Cards Grid */}
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4 pt-2">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-2xl border border-slate-200/80 dark:border-white/10 bg-white/80 dark:bg-[#0B1026]/80 p-6 space-y-4 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <div className="h-5 w-28 rounded-lg ms-skeleton" />
              <div className="h-5 w-14 rounded-full ms-skeleton" />
            </div>
            <div className="h-9 w-24 rounded-xl ms-skeleton" />
            <div className="space-y-2.5 pt-2">
              <div className="h-3.5 w-full rounded-md ms-skeleton" />
              <div className="h-3.5 w-5/6 rounded-md ms-skeleton" />
              <div className="h-3.5 w-4/6 rounded-md ms-skeleton" />
            </div>
            <div className="h-10 w-full rounded-xl ms-skeleton mt-4" />
          </div>
        ))}
      </div>
    </div>
  );
}
