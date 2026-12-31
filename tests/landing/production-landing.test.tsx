import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ProductionLandingPage from "@/app/page";
import { HOME_FAQ } from "@/lib/seo/homeFaq";

// Mock next-auth/react
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: null, status: "unauthenticated" }),
  signIn: vi.fn(),
}));

describe("Stitch Editorial Landing Page with Header, Footer & Continuous Proof", () => {
  it("renders all canonical sections seamlessly on warm sunlit stone canvas", () => {
    const html = renderToStaticMarkup(React.createElement(ProductionLandingPage));

    // Section 1: Floating Glassmorphic Pill Header (LandingNav)
    expect(html).toContain("satat.");
    expect(html).toContain("Sign in");
    expect(html).toContain("Start free");
    expect(html).toContain("Timeline");
    expect(html).toContain("AI Snap");
    expect(html).toContain("Orbit");
    expect(html).toContain("Proof");

    // Section 2: Hero (Separated Start free & Google OAuth button)
    expect(html).toContain("A GENTLER WAY TO STAY CONTINUOUS");
    expect(html).toContain("Your body doesn&#x27;t live in");
    expect(html).toContain("five separate apps.");
    expect(html).toContain("Count calories from a photo, track workouts and plan your day in one app.");
    expect(html).toContain("Sign in with Google");
    expect(html).toContain("Upper Body");
    expect(html).toContain("at 6 PM · 5 exercises");
    expect(html).toContain("Upper body dumbbell strength training session");
    expect(html).toContain("Oatmeal with figs, berries, banana and nut butter");
    expect(html).toContain("Oatmeal &amp; Whey");
    expect(html).toContain("420 kcal · 34g Protein");

    // Section 3: Interactive User Day Timeline (#rhythm)
    expect(html).toContain("ONE DAY WITH SATAT");
    expect(html).toContain("A single day, in seamless motion.");
    expect(html).toContain("07:30 AM · MORNING");
    expect(html).toContain("Your whole day on one screen");
    expect(html).toContain("Workout, meals and tasks together");
    expect(html).toContain("01:15 PM · LUNCH");
    expect(html).toContain("Snap your lunch, see the calories");
    expect(html).toContain("640 kcal · 42g protein, for example");
    expect(html).toContain("06:30 PM · WORKOUT");
    expect(html).toContain("A workout that fits the day");
    expect(html).toContain("Weights from last time");
    expect(html).toContain("10:15 PM · BEFORE BED");
    expect(html).toContain("See what&#x27;s left for today");
    expect(html).toContain("28g protein to go, for example");

    // Section 4: HealthifySnap-Style Meal Scan Showcase (#snap)
    expect(html).toContain("SatatSnap");
    expect(html).toContain("Track Your Food With Just a Snap");
    expect(html).toContain("Take a photo of your meal and get calories, protein, carbs and fat. Then ask Orbit what to eat next.");
    expect(html).toContain("Try Snap with a Photo");
    expect(html).toContain("Paneer &amp; Egg Bowl");
    expect(html).toContain("454 Cal");
    expect(html).toContain("Grilled Paneer");
    expect(html).toContain("Boiled Egg &amp; Sweet Corn");
    expect(html).toContain("Edamame &amp; Greens");
    expect(html).toContain("Orbit");
    expect(html).toContain("Good protein here. You have 28g left for today.");

    // Section 5: Orbit Section (3D Depth-of-Field Floating Prompt Stage)
    expect(html).toContain("Meet Orbit, your AI food and fitness coach");
    expect(html).toContain("Orbit can see what you logged");
    expect(html).toContain("Talk to Orbit AI");
    expect(html).toContain("orbit-3d-");
    expect(html).toContain("How was my protein intake today?");
    expect(html).toContain("What can I eat late at night?");
    expect(html).toContain("High protein vegetarian dinner ideas?");
    expect(html).toContain("I only have 20 minutes today");
    expect(html).toContain("What did I lift last Monday?");
    expect(html).toContain("How do I reach 135g protein?");
    expect(html).toContain("Plan my tasks for tomorrow");
    expect(html).toContain("Analyze my 7-day strength trend");

    // Section 6: Continuous Proof (28-Day Organic Rhythm Matrix)
    expect(html).toContain("STREAKS THAT ALLOW REST");
    expect(html).toContain("Why continuous beats");
    expect(html).toContain("perfect.");
    expect(html).toContain("A rest day still counts. Log anything, even one meal or one finished task, and your streak keeps going.");
    expect(html).toContain("Day 7 · Start");
    expect(html).toContain("Day 14 · Rested");
    expect(html).toContain("Day 28 · Flow");
    expect(html).toContain("Counting only workouts: back to day 0 ✕");
    expect(html).toContain("SATAT: 14 days, rest included ✓");

    // Section 7: Final CTA in dark botanical card
    expect(html).toContain("START YOUR PRACTICE");
    expect(html).toContain("Build a body and routine you can");
    expect(html).toContain("actually keep.");
    expect(html).toContain("text-[#6EE7B7]");
    expect(html).toContain("Start free");

    // Section 8: Grounded Footer
    expect(html).toContain("Timeline");
    expect(html).toContain("AI Snap");
    expect(html).toContain("Orbit");
    expect(html).toContain("Proof");
    expect(html).toContain("Rooted in सतत् (Satat) — the Sanskrit word for continuous.");
  });

  it("confirms removed legacy SaaS sections and fake testimonials are NOT present", () => {
    const html = renderToStaticMarkup(React.createElement(ProductionLandingPage));

    // Confirm removed legacy sections are NOT present in app/page.tsx
    expect(html).not.toContain("THE FRAGMENTATION TRAP");
    expect(html).not.toContain("THE UNBROKEN THREAD");
    expect(html).not.toContain("DYNAMIC REBALANCING");
    expect(html).not.toContain("Rolling 28-Day Adherence");

    // Confirm fake testimonials are NOT present
    expect(html).not.toContain("Priya M.");
    expect(html).not.toContain("Rahul K.");
    expect(html).not.toContain("Ananya S.");
  });

  it("claims nothing the app doesn't do", () => {
    // Visible words only: Orbit's drawing has a "sleep" class.
    const text = renderToStaticMarkup(React.createElement(ProductionLandingPage)).replace(/<[^>]*>/g, " ");
    for (const claim of ["leep", "dopamine", "lycemic", "ortisol", "ircadian", "iological", "Measured Strength", "Auto-Bridged"]) {
      expect(text).not.toContain(claim);
    }
  });

  it("says what SATAT does and answers common questions in plain words", () => {
    const html = renderToStaticMarkup(React.createElement(ProductionLandingPage));
    expect(html).toContain("What you can do with SATAT");
    expect(html).toContain('href="/calories"');
    expect(html).toContain('href="/exercises"');
    for (const { q } of HOME_FAQ) expect(html).toContain(q);
  });

  it("the example calendar matches the numbers beside it", () => {
    const html = renderToStaticMarkup(React.createElement(ProductionLandingPage));
    expect(html).toContain("9 workouts, 5 rest days");
    // Opens on the 14-day example. Only desktop has this card; the phone page shows the month rings,
    // checked in phone-home-and-prototype.test.ts.
    expect(html.match(/>Rested</g) ?? []).toHaveLength(5);
    expect(html).toContain("7 days in a row");
  });
});
