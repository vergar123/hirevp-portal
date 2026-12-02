// Grey placeholder blocks shown while a page loads (the real page replaces them as soon as its data is ready)
export function Bar({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-lg bg-slate-200/80 ${className}`} />;
}

// A list of cards (admin lists)
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Bar className="h-8 w-56" />
        <Bar className="h-9 w-64" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3">
            <Bar className="h-12 w-12 shrink-0 rounded-xl" />
            <div className="flex-1 space-y-2"><Bar className="h-4 w-40" /><Bar className="h-3 w-24" /></div>
            <Bar className="hidden h-12 w-48 sm:block" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading...</span>
    </div>
  );
}

// A profile page: a side card and two content cards
export function ProfileSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading" className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className="space-y-4 rounded-2xl bg-white p-6 shadow-md ring-1 ring-slate-100">
          <div className="flex items-center gap-4"><Bar className="h-16 w-16 rounded-2xl" /><div className="flex-1 space-y-2"><Bar className="h-5 w-40" /><Bar className="h-3 w-20" /></div></div>
          <Bar className="h-3 w-48" /><Bar className="h-3 w-36" /><Bar className="h-3 w-44" />
        </div>
        <Bar className="h-16 rounded-2xl" />
      </div>
      <div className="space-y-4">
        <div className="space-y-4 rounded-2xl bg-white p-5 shadow-md ring-1 ring-slate-100"><Bar className="h-6 w-32" /><Bar className="h-24" /></div>
        <div className="space-y-4 rounded-2xl bg-white p-5 shadow-md ring-1 ring-slate-100"><Bar className="h-6 w-32" /><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Bar key={i} className="h-20" />)}</div></div>
      </div>
      <span className="sr-only">Loading...</span>
    </div>
  );
}
