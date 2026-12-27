/**
 * Plain-language Privacy Policy and Terms, written from what the code does.
 * A starting draft for the owner to review (ideally with a lawyer) before launch.
 * Keep it in step with lib/account/userData.ts and the AI providers in lib/ai.
 */
export const LEGAL_UPDATED = "27 December 2026";

/** Set NEXT_PUBLIC_SUPPORT_EMAIL in the deploy settings; the pages show it as the contact. */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || "";

export interface LegalSection { heading: string; body: string[] }

/** Services that receive user content to make features work. */
export const AI_PROCESSORS = [
  { name: "DeepSeek", use: "reads meal photos and meal descriptions to estimate dishes, portions and nutrition" },
  { name: "Google Gemini", use: "backup for meal photo scans and Orbit when the main service is busy" },
  { name: "Groq", use: "turns voice recordings into text, and powers Orbit replies and weekly summaries" },
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    heading: "The short version",
    body: [
      "SATAT helps you plan your day, train and eat well. To do that it stores what you log, and sends some of it to AI services to read photos, voice and messages.",
      "We don't sell your data. Free accounts see a few ads from Google that are not personalised to you; Pro accounts see none. We don't use analytics trackers.",
      "You can download everything we hold about you, or delete your account, at any time from Settings → Data & privacy. After deletion we may keep one small record, described below, to stop repeat free trials.",
    ],
  },
  {
    heading: "What we store",
    body: [
      "Your Google account basics: name, email address and profile picture, used to sign you in.",
      "Your profile and goals: age, sex, height, weight, activity level, targets and preferences you choose during setup.",
      "What you log: meals (including a small thumbnail of scanned meal photos), workouts, body weight, tasks, projects and habits.",
      "If you turn on health sync: steps and workouts sent from your watch or phone.",
      "If you turn on reminders: a notification address for your browser or phone.",
      "How many AI requests you made today and this month, so we can keep fair-use limits.",
      "If you buy Pro on the website: which pass, the amount, and the payment reference. Razorpay takes the payment under its own policy; we never see your card or UPI details.",
    ],
  },
  {
    heading: "AI services we use",
    body: [
      "Some features send your content to outside AI services, only when you use that feature:",
      ...AI_PROCESSORS.map(p => `${p.name}: ${p.use}.`),
      "Full-size meal photos and voice recordings are sent for analysis and are not kept by SATAT. These services process the content under their own terms and policies.",
      "AI estimates can be wrong. Check portions and nutrition before relying on them.",
    ],
  },
  {
    heading: "Ads on the Free plan",
    body: [
      "Free accounts see a few ads, shown by Google (AdSense). We ask Google for non-personalised ads only: they are chosen from the screen you are on, not from your profile, history or interests.",
      "Google may still use cookies or a device identifier to limit how often an ad repeats, count views and prevent fraud, under its own privacy policy.",
      "We never share what you log (meals, workouts, weight, health answers or messages to Orbit) with advertisers or Google's ad services.",
      "Pro accounts see no ads.",
    ],
  },
  {
    heading: "Where your data lives",
    body: [
      "Your data is stored in Google Firebase (Cloud Firestore) and sign-in uses Google. The app is hosted on Vercel. These providers may store or process data outside India.",
    ],
  },
  {
    heading: "Your choices and rights",
    body: [
      "Download your data: Settings → Data & privacy → Download my data gives you a JSON file of everything in your account.",
      "Delete your account: Settings → Data & privacy → Delete account permanently removes your data and sign-in record. This can't be undone. You can also do it in any browser on the Delete your account page linked below, without the app.",
      "Correct your data: you can edit or delete any entry in the app, and change your profile in Settings.",
      "Health information you log is sensitive. Only you can see it; we use it only to run the features you use.",
    ],
  },
  {
    heading: "What we keep after you delete your account",
    body: [
      "If you used the free trial, bought Pro, or used AI features that month, we keep one small record. This stops someone deleting and rejoining to get repeat free trials or AI requests.",
      "It holds a scrambled ID made from your Google account ID, whether you can still have the free trial, and how many of each type of AI request you made that month. It doesn't hold your name, email address or anything you logged.",
      "We use it only if you sign in to SATAT again with the same Google account. We keep it for as long as SATAT has a free trial or AI limits.",
    ],
  },
  {
    heading: "Children",
    body: ["SATAT is for people aged 18 and over. Setup stops if you enter an age under 18, and that age isn't saved."],
  },
  {
    heading: "Changes and contact",
    body: [
      "If we change this policy we'll update the date above and tell you in the app for important changes.",
      SUPPORT_EMAIL ? `Questions or requests: ${SUPPORT_EMAIL}.` : "Questions or requests: use Settings → Data & privacy to download or delete your data at any time.",
    ],
  },
];

export const TERMS_SECTIONS: LegalSection[] = [
  {
    heading: "Using SATAT",
    body: [
      "By using SATAT you agree to these terms and to the Privacy Policy. You must be 18 or older.",
      "Sign-in is with your Google account. Keep it secure; you're responsible for activity in your account.",
    ],
  },
  {
    heading: "Not medical advice",
    body: [
      "SATAT, including Orbit and meal scanning, gives general wellness information and estimates. It is not medical, nutritional or fitness advice from a professional.",
      "Calorie and macro numbers from photos, voice or text are estimates and can be wrong. Talk to a doctor or qualified professional before changing your diet or exercise, especially if you have a health condition, are pregnant, or have a history of disordered eating.",
    ],
  },
  {
    heading: "Fair use",
    body: [
      "AI features have daily limits so the service stays available for everyone. Don't misuse the service: no automated or bulk requests, no attempts to break security, and no uploading content you don't have the right to share.",
    ],
  },
  {
    heading: "Your content",
    body: [
      "What you log stays yours. You let us store and process it only to run SATAT for you, as described in the Privacy Policy.",
      "You can delete your account at any time from Settings → Data & privacy. We may suspend accounts that misuse the service.",
    ],
  },
  {
    heading: "The service",
    body: [
      "SATAT is provided as it is. We work to keep it running and accurate but can't promise it will always be available or error-free. To the extent the law allows, we aren't liable for losses from relying on estimates or from interruptions to the service.",
      "We may update these terms; we'll change the date above and tell you in the app about important changes.",
    ],
  },
  {
    heading: "Contact",
    body: [SUPPORT_EMAIL ? `Questions: ${SUPPORT_EMAIL}.` : "Questions: see the Privacy Policy for how to manage your data."],
  },
];
