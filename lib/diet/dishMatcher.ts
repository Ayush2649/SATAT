/**
 * SATAT (सतत्) — Smart Culinary Dish-to-Photo Auto-Matcher & Category Inference
 */

export function formatMealTimeAndCategory(
  createdAt?: number | string,
  mealType?: string,
  mealName?: string
): {
  timeLabel: string;
  categoryLabel: string;
} {
  const d = createdAt ? new Date(createdAt) : new Date();
  const hours = isNaN(d.getTime()) ? new Date().getHours() : d.getHours();
  const minutes = isNaN(d.getTime()) ? new Date().getMinutes() : d.getMinutes();

  const period = hours >= 12 ? "PM" : "AM";
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  const timeLabel = `${String(displayHours).padStart(2, "0")}:${String(minutes).padStart(2, "0")} ${period}`;

  const normalizedType = (mealType || "").toLowerCase();
  const normalizedName = (mealName || "").toLowerCase();

  let categoryLabel = "";
  if (normalizedType === "breakfast" || /\bbreakfast\b/i.test(normalizedName)) {
    categoryLabel = "BREAKFAST";
  } else if (normalizedType === "lunch" || /\blunch\b/i.test(normalizedName)) {
    categoryLabel = "LUNCH";
  } else if (normalizedType === "dinner" || /\bdinner\b/i.test(normalizedName)) {
    categoryLabel = "DINNER";
  } else if (normalizedType === "snack" || /\bsnack\b/i.test(normalizedName)) {
    categoryLabel = "SNACK";
  } else if (hours >= 5 && hours < 11) {
    categoryLabel = "BREAKFAST";
  } else if (hours >= 11 && hours < 16) {
    categoryLabel = "LUNCH";
  } else if (hours >= 16 && hours < 19) {
    categoryLabel = "EVENING FUEL";
  } else if (hours >= 19 && hours < 23) {
    categoryLabel = "DINNER";
  } else {
    categoryLabel = "NIGHT RESTORATION";
  }

  return { timeLabel, categoryLabel };
}
