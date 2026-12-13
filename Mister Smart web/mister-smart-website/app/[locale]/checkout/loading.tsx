export default function CheckoutLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12 space-y-8"
    >
      {/* Header Bar Skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2.5">
          <div className="h-4 w-28 rounded-lg ms-skeleton" />
          <div className="h-8 w-72 sm:w-96 rounded-2xl ms-skeleton" />
        </div>
        <div className="h-10 w-44 rounded-xl ms-skeleton" />
      </div>

      {/* 2-Column Checkout Skeleton */}
      <div className="grid gap-8 lg:grid-cols-12 items-start">
        <div className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-white/10 bg-white/95 dark:bg-[#0B1026]/95 p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 rounded-xl ms-skeleton" />
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 pt-4 border-t border-slate-200 dark:border-white/10">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-11 rounded-xl ms-skeleton" />
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3 pt-4 border-t border-slate-200 dark:border-white/10">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-24 rounded-2xl ms-skeleton" />
            ))}
          </div>
          <div className="h-14 w-full rounded-2xl ms-skeleton" />
        </div>

        <div className="lg:col-span-5 rounded-3xl border border-purple-400/40 dark:border-cyan-400/30 bg-[#0B1026] p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="h-6 w-32 rounded-full ms-skeleton" />
          <div className="h-10 w-48 rounded-xl ms-skeleton" />
          <div className="space-y-3 pt-4 border-t border-white/10">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-4 w-full rounded-md ms-skeleton" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
