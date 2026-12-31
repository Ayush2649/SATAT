"use client";

import Link from "next/link";
import { CheckSquare, Dumbbell, Home, Utensils, type LucideIcon } from "lucide-react";
import { OrbitHalo } from "@/components/orbit/OrbitHalo";
import { haptic } from "@/lib/ui/haptics";

const TABS: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Today", href: "/dashboard", icon: Home },
  { label: "Fuel", href: "/dashboard/diet", icon: Utensils },
  { label: "Train", href: "/dashboard/workout", icon: Dumbbell },
  { label: "Plan", href: "/dashboard/tasks", icon: CheckSquare },
];

const isOn = (href: string, path: string) => (href === "/dashboard" ? path === href : path.startsWith(href));

/** The phone's bottom bar: two pages, Orbit, two pages. */
export default function BottomBar({ pathname, hidden, onOrbit }: { pathname: string; hidden: boolean; onOrbit: () => void }) {
  const tab = ({ label, href, icon: Icon }: (typeof TABS)[number]) => (
    <Link key={href} href={href} aria-current={isOn(href, pathname) ? "page" : undefined} className="bbar-tab press">
      <Icon aria-hidden="true" />
      {label}
    </Link>
  );
  return (
    <nav className="bbar md:hidden" data-hidden={hidden} aria-label="Primary navigation">
      {TABS.slice(0, 2).map(tab)}
      <button
        type="button"
        onClick={() => { haptic("tap"); onOrbit(); }}
        aria-current={isOn("/dashboard/orbit", pathname) ? "page" : undefined}
        className="bbar-orbit press"
      >
        <OrbitHalo size={86} aria-hidden="true" />
        Orbit
      </button>
      {TABS.slice(2).map(tab)}
    </nav>
  );
}
