export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Orbit" className="w-full min-h-[60dvh] flex items-center justify-center">
      <div className="h-16 w-16 rounded-full bg-[var(--surface-subtle,#EFECE4)] animate-pulse" />
    </div>
  );
}
