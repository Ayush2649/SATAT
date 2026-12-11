export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading settings" className="w-full space-y-4 pb-24 animate-pulse">
      <div className="h-8 w-40 rounded-lg bg-[var(--surface-subtle,#EFECE4)]" />
      <div className="h-28 rounded-2xl bg-[var(--surface-subtle,#EFECE4)]" />
      <div className="h-48 rounded-2xl bg-[var(--surface-subtle,#EFECE4)]" />
      <div className="h-32 rounded-2xl bg-[var(--surface-subtle,#EFECE4)]" />
    </div>
  );
}
