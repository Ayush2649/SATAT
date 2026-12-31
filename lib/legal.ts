/**
 * Plain-language Privacy Policy and Terms, written from what the code does.
 * A starting draft for the owner to review (ideally with a lawyer) before launch.
 * Keep it in step with lib/account/userData.ts and the AI providers in lib/ai.
 */
export const LEGAL_UPDATED = "31 December 2026";
/** The Terms and the refund policy, which changed when the no-refunds rule was set. */
export const TERMS_UPDATED = "28 December 2026";

/** Set NEXT_PUBLIC_SUPPORT_EMAIL in the deploy settings; the pages show it as the contact. */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || "";

export interface LegalSection { heading: string; body: string[] }

/** Services that receive user content to make features work. */
export const AI_PROCESSORS = [
  { name: "DeepSeek", use: "reads meal photos and descriptions, writes Orbit replies and meal and workout summaries, and sorts what you said in a voice log" },
  { name: "Google Gemini", use: "backup for meal photo scans and Orbit when the main services are busy" },
  { name: "Groq", use: "turns voice recordings into text, and is the backup for Orbit, summaries and meal descriptions" },
];

export const PRIVACY_SECTIONS: LegalSection[] = [
  {
    heading: "The short version",
    body: [
      "SATAT helps you plan your day, train and eat well. To do that it stores what you log, and sends some of it to AI services to read photos, voice and messages.",
      "We don't sell your data. SATAT has no ads today, and we don't use analytics trackers.",
      "You can download everything we hold about you, or delete your account, at any time from Settings → Data & privacy. After deletion we may keep one small record, described below, to stop repeat free trials.",
    ],
  },
  {
    heading: "What we store",
    body: [
      "Your Google account basics: name, email address and profile picture, used to sign you in.",
      "Your profile and goals: age, sex, height, weight, activity level, targets and preferences you choose during setup.",
      "What you log: meals (including a small thumbnail of scanned meal photos), workouts, body weight, tasks, projects and habits.",
      "What you tell Orbit about yourself that helps it coach you, such as an injury, a food you avoid or when you train, and plans you mention, such as “I’ll train at 7”, so it can ask how they went. It is set not to keep medicines or medical conditions. You can see and delete each one in Settings → What Orbit remembers.",
      "If you turn on health sync: steps and workouts sent from your watch or phone.",
      "If you turn on reminders: a notification address for your browser or phone.",
      "How many AI requests you made today and this month, so we can keep fair-use limits.",
      "If you buy Pro on the website: which pass, the amount, and the payment reference. Razorpay takes the payment under its own policy; we never see your card or UPI details.",
    ],
  },
  {
    heading: "How we see SATAT being used",
    body: [
      "To improve SATAT, its owner can see usage numbers for the whole app and for each account, listed by a short ID, not a name.",
      "They are when the account was made and last opened, whether setup was finished, the plan, how many meals and workouts were logged, how many AI requests were made, and where you heard about SATAT.",
      "That page doesn't show what you logged, your weight or health answers, or your messages to Orbit. The numbers come from SATAT's own records and aren't sent to an analytics company.",
    ],
  },
  {
    heading: "AI services we use",
    body: [
      "Some features send your content to outside AI services, only when you use that feature:",
      ...AI_PROCESSORS.map(p => `${p.name}: ${p.use}.`),
      "Orbit and summaries need some of your log to answer. Along with your message we send the parts that help, such as your first name, meals, workouts, body weight, goals, tasks and what Orbit remembers about you.",
      "DeepSeek is a company in China and says it stores the data it receives there. The other services may process data outside India too.",
      "Full-size meal photos and voice recordings are sent for analysis and are not kept by SATAT. These services process the content under their own terms and policies.",
      "AI estimates can be wrong. Check portions and nutrition before relying on them.",
    ],
  },
  {
    heading: "Ads",
    body: [
      "SATAT has no ads today, on Free or Pro.",
      "We may add a few ads to the Free plan later. If we do, we will update this policy before the first one appears, and say which company shows them and what it collects.",
      "Those ads will not be personalised to you, and Pro won't have them.",
      "We never share what you log (meals, workouts, weight, health answers or messages to Orbit) with advertisers.",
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
      "Health information you log is sensitive. Other SATAT users can't see it. We use it only to run the features you use, which includes sending what an AI feature needs to the services above.",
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
      "AI features have daily and monthly limits so the service stays available for everyone. Don't misuse the service: no automated or bulk requests, no attempts to break security, and no uploading content you don't have the right to share.",
    ],
  },
  {
    heading: "Buying Pro",
    body: [
      "Pro is a one-time pass for 30 days or one year. It doesn't renew by itself.",
      "Payments for Pro are final and are not refunded, except as described in the Refund and Cancellation Policy linked below.",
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

/** The owner's rule: no refunds. Payment mistakes are put right, because that isn't a change of mind. */
export const REFUND_SECTIONS: LegalSection[] = [
  {
    heading: "The short version",
    body: [
      "We don't give refunds on Pro. Once you've paid and Pro is on, the payment is final, even if you don't use all of it.",
      "You can try Pro free for 7 days first, once per account, with no payment details. Please use the trial to decide before you pay.",
    ],
  },
  {
    heading: "Cancelling",
    body: [
      "There is nothing to cancel. Pro is a one-time pass for 30 days or one year. It never renews by itself, so you won't be charged again unless you buy again.",
      "The free trial never turns into a payment.",
      "If you stop using SATAT early, Pro stays on until its end date and the unused days are not refunded. If you delete your account, any Pro time left ends then and is not refunded.",
    ],
  },
  {
    heading: "If a payment goes wrong",
    body: [
      "A payment mistake is different from changing your mind. If you were charged twice by mistake, or you paid and Pro didn't turn on, tell us and we'll put it right by turning Pro on or returning that payment.",
      "Money we return goes back to the way you paid. Banks usually take 5 to 7 working days to show it.",
    ],
  },
  {
    heading: "Your rights",
    body: ["Nothing here takes away any right you have under Indian consumer law."],
  },
  ...(SUPPORT_EMAIL ? [{
    heading: "Contact",
    body: [`Payment problems: ${SUPPORT_EMAIL}. Include the date, the amount and the payment ID from your receipt. Never send card details, a UPI PIN or an OTP.`],
  }] : []),
];
