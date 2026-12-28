import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

describe("Sprint 7.9: SATAT Geometric Logo Mark, HealthifySnap Sticky Scroll & Orbit 3D Stage Verification", () => {
  const landingNavSource = fs.readFileSync(
    path.resolve(__dirname, "../../components/landing/LandingNav.tsx"),
    "utf8"
  );
  const footerSource = fs.readFileSync(
    path.resolve(__dirname, "../../components/landing/Footer.tsx"),
    "utf8"
  );
  const mealScanSource = fs.readFileSync(
    path.resolve(__dirname, "../../components/landing/MealScanShowcase.tsx"),
    "utf8"
  );
  const orbitSectionSource = fs.readFileSync(
    path.resolve(__dirname, "../../components/landing/OrbitSection.tsx"),
    "utf8"
  );

  it("1. Navbar & Footer render the exact SATAT Geometric S Logo component without plain text 'S' circle", () => {
    // LandingNav uses Logo from @/components/Logo
    expect(landingNavSource).toContain('import Logo from "@/components/Logo"');
    expect(landingNavSource).toContain("<Logo size={34}");
    expect(landingNavSource).not.toContain(">S</div>");

    // Footer uses Logo from @/components/Logo
    expect(footerSource).toContain('import Logo from "@/components/Logo"');
    expect(footerSource).toContain("<Logo size={26}");
  });

  it("2. HealthifySnap #snap section uses a sticky clip stage below floating header and scroll progress listener", () => {
    expect(mealScanSource).toContain('id="snap"');
    expect(mealScanSource).toContain("HEADER_OFFSET_PX: 80");
    expect(mealScanSource).toContain("100svh");
    expect(mealScanSource).toContain("overflow-hidden");
    expect(mealScanSource).toContain("updateScrollProgress");
  });

  it("3. Left column is ultra-clean with zero manual step buttons, matching HealthifySnap", () => {
    expect(mealScanSource).toContain("SatatSnap");
    expect(mealScanSource).toContain("Track Your Food With Just a Snap");
    expect(mealScanSource).toContain(
      "Take a photo of your meal and get calories, protein, carbs and fat. Then ask Orbit what to eat next."
    );
    expect(mealScanSource).toContain("Try Snap with a Photo");

    // Zero manual step buttons
    expect(mealScanSource).not.toContain("1. Snap Plate");
    expect(mealScanSource).not.toContain("2. Instant Macros");
    expect(mealScanSource).not.toContain("3. Orbit Action");
  });

  it("4. Right column features iPhone mockup, 2 scroll-driven auto-popping cards, and cross-fading caption", () => {
    // Phone Mockup & Photo
    expect(mealScanSource).toContain("/photos/diet-vegetarian");
    expect(mealScanSource).toContain("VIDEO");
    expect(mealScanSource).toContain("PHOTO");
    expect(mealScanSource).toContain("PORTRAIT");
    expect(mealScanSource).toContain("PANO");

    // Card 1 — Nutrition Breakdown
    expect(mealScanSource).toContain("Paneer &amp; Egg Bowl");
    expect(mealScanSource).toContain("454 Cal");
    expect(mealScanSource).toContain("Grilled Paneer");
    expect(mealScanSource).toContain("1 katori · 242 Cal");
    expect(mealScanSource).toContain("Boiled Egg &amp; Sweet Corn");
    expect(mealScanSource).toContain("1 cup · 159 Cal");
    expect(mealScanSource).toContain("Edamame &amp; Greens");
    expect(mealScanSource).toContain("0.5 cup · 53 Cal");

    // Card 2 — Orbit Actionable Insight
    expect(mealScanSource).toContain("Orbit");
    expect(mealScanSource).toContain(
      "Good protein here. You have 28g left for today."
    );

    // Dynamic 3-stage caption line
    expect(mealScanSource).toContain("Snap a photo of your meal.");
    expect(mealScanSource).toContain("SATAT names the foods in your photo and adds them up.");
    expect(mealScanSource).toContain("Orbit looks at your day and tells you what would help next.");
  });

  it("5. Orbit section (#orbit) renders 3D Depth-of-Field stage with focal stack and 8 non-wrapping floating prompt cards", () => {
    expect(orbitSectionSource).toContain('id="orbit"');
    expect(orbitSectionSource).toContain('size={256} state="active"');
    expect(orbitSectionSource).toContain("Meet Orbit, your AI food and fitness coach");
    expect(orbitSectionSource).toContain(
      "Orbit can see what you logged"
    );
    expect(orbitSectionSource).toContain("Talk to Orbit AI");

    // 4 Crisp Foreground Cards
    expect(orbitSectionSource).toContain("How was my protein intake today?");
    expect(orbitSectionSource).toContain("What can I eat late at night?");
    expect(orbitSectionSource).toContain("High protein vegetarian dinner ideas?");
    expect(orbitSectionSource).toContain("I only have 20 minutes today");
    expect(orbitSectionSource).toContain("satatFloatSlow");

    // 4 Softly Blurred Background Cards
    expect(orbitSectionSource).toContain("What did I lift last Monday?");
    expect(orbitSectionSource).toContain("How do I reach 135g protein?");
    expect(orbitSectionSource).toContain("Plan my tasks for tomorrow");
    expect(orbitSectionSource).toContain("Analyze my 7-day strength trend");
    expect(orbitSectionSource).toContain("blur-[1.5px] opacity-45 scale-90");
    expect(orbitSectionSource).toContain("satatFloatDelayed");

    // Non-wrapping card formatting
    expect(orbitSectionSource).toContain("whitespace-nowrap");
  });
});
