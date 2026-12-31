import type { OrbitSuggestedAction } from "@/types/orbit";

/** The buttons under a reply. They must continue what the person asked about, or not be there at all. */
type Topic = "training" | "food" | "water" | "tasks";

const TOPICS: Record<Topic, RegExp> = {
  training: /\b(work\s?outs?|exercis\w*|train(?:ed|ing|s)?|gym|leg\s?day|legs?|chest|biceps?|triceps?|shoulders?|glutes?|hamstrings?|calves|quads?|abs|squats?|deadlifts?|bench|lunges?|push[- ]?ups?|pull[- ]?ups?|cardio|run(?:s|ning)?|sets?|reps?|stretch\w*|warm[- ]?up)\b/i,
  food: /\b(meals?|eat\w*|ate|food|breakfast|lunch|dinner|snacks?|nutrition|diet|calories?|kcal|protein|carbs?|macros?|recipes?|cook\w*|rice|rotis?|dal|paneer|eggs?|chicken|curd|bhurji)\b/i,
  water: /\b(water|hydrat\w*|\d+\s?ml)\b/i,
  tasks: /\b(tasks?|to-?dos?|projects?|deep work|focus (?:timer|block|session)|priorit\w*|schedule|meetings?|deadlines?)\b/i,
};

export const topicsOf = (text: string): Topic[] => (Object.keys(TOPICS) as Topic[]).filter((t) => TOPICS[t].test(text));

const chip = (label: string, prompt: string): OrbitSuggestedAction => ({ label, prompt });

function topicChips(topic: Topic, message: string): OrbitSuggestedAction[] {
  if (topic === "training") {
    const wantsPlan = /\b(what should|structure|plan|routine|split|suggest|recommend|give me|which)\b/i.test(message);
    return [
      wantsPlan ? chip("Make it shorter", "Give me a shorter version of that workout") : chip("What should I train next?", "What should I train next?"),
      chip("Show my last workout", "What did I do in my last workout?"),
    ];
  }
  if (topic === "food") {
    return [
      chip("Suggest something else", "Suggest a different meal"),
      chip("See my remaining protein", "How many calories and protein do I have left for today?"),
    ];
  }
  if (topic === "water") return [chip("Add 500 ml of water", "Log 500ml of water")];
  return [chip("What should I do first?", "Which task should I do first today?"), chip("Show today's tasks", "Show my scheduled tasks for today")];
}

/** "Want me to write out the full session so you can log it?" becomes a button that says yes to exactly that. */
function acceptOffer(reply: string): OrbitSuggestedAction[] {
  const offer = reply.trim().match(/(?:want me to|should i|shall i|would you like me to)\s+([^.?!\n]{4,120})\?["”']?$/i)?.[1];
  // "…a leg day or a push day?" is a choice, and "yes" would not answer it.
  if (!offer || /\bor\b/i.test(offer)) return [];
  const doIt = offer.replace(/\s+so (?:that )?you\b.*$/i, "").replace(/\byour\b/gi, "my").replace(/\byou\b/gi, "me").trim();
  return [chip("Yes, please", `Yes, ${doIt}`)];
}

const tidy = (list: unknown): OrbitSuggestedAction[] =>
  (Array.isArray(list) ? list : [])
    .filter((s) => typeof s?.label === "string" && typeof s?.prompt === "string")
    .map((s) => chip(s.label.trim(), s.prompt.trim()))
    .filter((s) => s.label.length > 1 && s.label.length <= 40 && s.prompt.length > 1 && s.prompt.length <= 200 && !/^\.+$/.test(s.label));

/** What the exchange is about: the person's words decide, and the reply only when they name no topic ("yes, do it"). */
const topicsIn = (message: string, reply: string) => {
  const asked = topicsOf(message);
  return asked.length ? asked : topicsOf(reply);
};

/** The model's own ideas, without any about something the person did not bring up (food under a leg-day question). */
export function onTopicOnly(message: string, reply: string, fromModel: unknown): OrbitSuggestedAction[] {
  const topics = topicsIn(message, reply);
  return tidy(fromModel).filter((s) => {
    const about = topicsOf(`${s.label} ${s.prompt}`);
    return !about.length || !topics.length || about.some((t) => topics.includes(t));
  }).slice(0, 3);
}

/** Up to 3 follow-ups for a question: the model's, or a yes to Orbit's own offer plus ideas on the same topic. */
export function followUps(message: string, reply: string, fromModel: unknown): OrbitSuggestedAction[] {
  const own = onTopicOnly(message, reply, fromModel);
  if (own.length) return own;
  const topics = topicsIn(message, reply);
  // Two topics at once: one button for each reads better than two for the first.
  const ideas = topics.length > 1 ? topics.map((t) => topicChips(t, message)[0]) : topics.flatMap((t) => topicChips(t, message));
  return [...acceptOffer(reply), ...ideas].slice(0, 3);
}
