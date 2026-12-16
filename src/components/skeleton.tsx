export function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-6 lg:px-8" aria-busy="true" aria-label="Loading dashboard">
      <div className="mb-6 flex items-center justify-between border-b border-line/60 pb-3">
        <div className="skeleton h-9 w-40" />
        <div className="skeleton hidden h-9 w-80 sm:block" />
        <div className="skeleton h-9 w-52" />
      </div>
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="skeleton h-56 lg:col-span-5" style={{ borderRadius: 26 }} />
        <div className="skeleton h-56 lg:col-span-7" style={{ borderRadius: 26 }} />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skeleton h-32 lg:col-span-3" style={{ borderRadius: 26 }} />
        ))}
        <div className="skeleton h-96 lg:col-span-12" style={{ borderRadius: 26 }} />
      </div>
    </div>
  );
}
