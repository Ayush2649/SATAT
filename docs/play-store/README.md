# Putting SATAT on Google Play

The Android app is SATAT's live site inside a small wrapper, so normal website updates
reach the app without a new Play release. Rules below were checked on 23 December 2026.
Google changes them, so trust Play Console if it says something different.

Replace `YOUR-ADDRESS` with the web address you choose, for example `satat-wellness.vercel.app`.

## 1. Decide these first

- [ ] **Web address.** The app is tied to it. If you want your own domain, set it up before step 3.
- [ ] **App ID: `com.satat.wellness`.** It can never change after the first upload. To use another,
      change `PLAY_PACKAGE` in `lib/playApp.ts` first.
- [ ] **Personal or business account.** Google requires a business account for "health apps, such as
      medical apps", and doesn't say clearly whether a fitness and food tracker counts. Ask Play
      support before paying. A business account needs a free D-U-N-S number (up to 30 days).
      If you earn money through the app, Google shows a personal account's full address publicly.

## 2. Get the website ready

- [ ] In Vercel, add `NEXT_PUBLIC_SUPPORT_EMAIL` with an email you're happy to show publicly, then redeploy.
      The privacy policy has no contact until you do.
- [ ] Open `https://YOUR-ADDRESS/delete-account` and check that it loads.

## 3. Make the Android package

1. Go to [pwabuilder.com](https://www.pwabuilder.com), enter `https://YOUR-ADDRESS` and choose
   **Package for stores → Android → Generate Package → Google Play**.
2. Set these options and leave the rest:

| Option | Value |
|---|---|
| Package ID | `com.satat.wellness` |
| App name / Short name | `SATAT` |
| Start URL | `/dashboard?app=play` (this is what hides buying Pro, so don't skip it) |
| Display mode | Standalone |
| Notification delegation | On |
| Location delegation | Off |
| Google Play billing | Off |
| Fallback behavior | Custom Tabs |
| Signing key | New |

3. Download the zip. **Keep a safe copy of the signing key file and its passwords, and never put them
   on GitHub or in a chat.** You need them for every future update.

## 4. Create the app and connect the site

1. Pay the $25 and create the app in [Play Console](https://play.google.com/console).
2. Upload the `.aab` file to **Internal testing** and add your own Gmail as a tester.
3. In Play Console, open **App integrity** and copy the **SHA-256** fingerprint of the
   *app signing key*. Copy the *upload key* one too.
4. In Vercel, add `ANDROID_CERT_SHA256` with both, separated by a comma, and redeploy.
   Fingerprints are public, so this is safe. You don't need PWABuilder's `assetlinks.json`; SATAT makes it.
5. Check that `https://YOUR-ADDRESS/.well-known/assetlinks.json` shows `com.satat.wellness`.

## 5. Check it on an Android phone

- [ ] No browser address bar at the top. If there is one, repeat step 4.
- [ ] Google sign-in works and returns to SATAT.
- [ ] No prices or "See Pro" in Settings, the home page or the monthly-limit message.
- [ ] An account that bought Pro on the website has Pro in the app.
- [ ] A reminder arrives, and tapping it opens the app, still with no prices.
- [ ] Camera and voice logging work.
- [ ] In normal Chrome on the same phone, the pricing page still sells Pro.

## 6. Fill in App content

| Form | Answer |
|---|---|
| Privacy policy | `https://YOUR-ADDRESS/privacy` |
| Account deletion | `https://YOUR-ADDRESS/delete-account` |
| Ads | **No** today, because no ads are running. Change it to **Yes** before you turn ads on |
| Sign-in details | SATAT only has Google sign-in, so make a spare Google account with sample data for the reviewers and enter its details in Play Console |
| Target audience | 18 and over |
| Health apps | Yes. Nutrition, weight and fitness tracking |
| Content rating | Fill in the questionnaire |

### Data safety (draft: read it before you submit)

Collected, linked to the person, needed for the app to work, and encrypted on the way:

| Google's name | What it is in SATAT |
|---|---|
| Name, Email address, User IDs | Google sign-in and profile picture |
| Health info | Height, weight, meals, water, daily notes |
| Fitness info | Workouts, and steps from a watch or phone |
| Photos | Meal photos: sent for analysis, and a small copy is kept |
| Voice or sound recordings | Sent to be turned into text; SATAT doesn't keep them |
| Other in-app messages | Messages to Orbit |
| Purchase history | Pro passes bought on the website |

- **Shared with others?** Google doesn't count companies that only process data for you. Check that the
  terms of DeepSeek, Google Gemini and Groq fit that before answering No.
- **Can people ask for deletion?** Yes.
- Update this form before turning on ads, because ad services collect data too.

## 7. Test, then release

1. New personal accounts need a **closed test with at least 12 testers, opted in for 14 days in a row**.
   They need Android phones. Invite about 20, in case some leave.
2. Apply for production access. Google says review usually takes seven days or less.

## Later

- **New wrapper versions:** only needed when Google raises its Android version rule (usually yearly) or
  when the name, icon or start address changes. Use the same signing key and a higher version code.
- **Selling Pro inside the app** needs Google Play billing, and Google takes 15%.
- **Health Connect** needs a small native Android add-on.
