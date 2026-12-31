import { OrbitHalo } from "@/components/orbit/OrbitHalo";

/** Orbit itself, already where the start screen shows it, so nothing jumps when the page is ready. */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Orbit" className="w-full min-h-[70dvh] flex items-center justify-center">
      <OrbitHalo size={184} animated={false} aria-hidden="true" />
    </div>
  );
}
