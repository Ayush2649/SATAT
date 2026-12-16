# Building the SATAT Sync shortcut (iPhone)

You build this once in Apple's Shortcuts app. Later you share it as a link and
every iPhone user installs it with one tap.

Before you start, open SATAT → Settings → Health sync and copy your sync link.

## Part 1: build it

Open **Shortcuts** → tap **+** → rename it to **SATAT Sync**. Add these actions
in order (search for each by name):

1. **Text**: paste your sync link into it.
2. **Date**: leave it on "Current Date".
3. **Format Date**: Date Format → **Custom** → type `yyyy-MM-dd`.
4. **Find Health Samples**: set Type to **Steps**. Add filter
   **Start Date** → **is today**.
5. **Calculate Statistics**: set it to **Sum** of the Health Samples.
6. **Round Number**: round the result to **Ones Place**.
7. **Get Contents of URL**:
   - URL: pick the **Text** from step 1.
   - Tap the arrow to show more → Method **POST** → Request Body **JSON**.
   - Add field `date` (type Text) → pick **Formatted Date**.
   - Add field `steps` (type Number) → pick **Rounded Number**.
8. **Show Notification**: type `SATAT: ` then insert **Rounded Number**, then
   ` steps sent. ` then insert **Contents of URL**.

Tap **Done**.

## Part 2: test A, does the number match?

1. Unlock the phone and run the shortcut. Allow Health access and allow the
   connection to your site when asked.
2. The notification should show a step count and a reply containing
   `"ok":true` and `"steps":1`.
3. Open the **Health** app → Browse → Activity → Steps → today.

Write down both numbers. They should match. If the shortcut's number is much
higher (often close to double), the phone and watch are both being counted;
tell me and we will fix the shortcut before going further.

## Part 3: test B, does it run while locked?

1. Shortcuts → **Automation** tab → **+** → **Time of Day**.
2. Pick a time 3 minutes from now, **Daily**, and choose **Run Immediately**.
3. Choose the **SATAT Sync** shortcut.
4. Lock the phone and leave it alone until 2 minutes after that time.
5. Unlock and read the notification.

Possible results:

- A step count and `"ok":true`: scheduled sync works while locked.
- 0 steps, an error, or no notification: Health was locked. Tell me, and the
  in-app guide will tell users to pick a time when they are usually on their
  phone, and to add the shortcut to the Home Screen for a one-tap sync.

## Part 4: share it (after both tests pass)

1. Edit the shortcut → tap the **Text** action's sync link → delete it.
2. Tap the shortcut name at the top → **Setup** (or the info button → Setup) →
   **Add Question** → choose the Text action → question:
   `Paste your SATAT sync link`.
3. Share → **Copy iCloud Link**.
4. Send me that link, or set it in Vercel as `NEXT_PUBLIC_STEPS_SHORTCUT_URL`.

Removing your own link in step 1 matters: it keeps your private link out of the
copy everyone else installs.

## What it does not send

Weight and workouts are left out. The shortcut would send your latest weight as
today's every day, even when it was measured weeks ago, and overwrite what you
logged by hand. Keep logging weight in SATAT.
