# Google Calendar setup (REQ-116)

Students sync their processed schedule to Google Calendar from **My schedule** ("Sync to Google Calendar"). The server
needs a Google OAuth client for this. Without it the app still runs, and the dialog says that calendar sync is not set up.
Do this once per machine that runs the server (your laptop and the evaluation laptop). It takes about 10 minutes.

The student always signs in on Google's own page. The app never asks for, sees or stores the Google password; it keeps
only the OAuth tokens Google returns, encrypted in the `calendarconnections` collection.

## 1. Create the Google Cloud project and enable the Calendar API
1. Go to https://console.cloud.google.com and sign in with any Google account (it does not have to be a GUC account).
2. Create a project, for example `USS calendar sync`, and select it.
3. **APIs & Services -> Library**, search for **Google Calendar API** and click **Enable**.

## 2. Consent screen (Google Auth Platform)
1. **APIs & Services -> OAuth consent screen** (shown as **Google Auth Platform**). Click **Get started** if asked.
2. **Branding**: app name `University Scheduling System`, your e-mail as the support and developer contact.
3. **Audience**: user type **External**, publishing status **Testing**.
4. **Audience -> Test users -> Add users**: add every Google account that will connect, **including the evaluator's**.
   In Testing mode only these accounts can sign in (up to 100).
5. **Data access -> Add or remove scopes**: add `.../auth/calendar.events`, `openid` and `.../auth/userinfo.email`.
   The app asks for nothing else: it can manage events, not read your other Google data.

## 3. Create the OAuth client
1. **Clients** (or **APIs & Services -> Credentials**) -> **Create client** -> application type **Web application**.
2. **Authorized redirect URIs** -> add exactly `http://localhost:5173/my-schedule`
   (no trailing slash; if the client runs elsewhere, use `<CLIENT_URL>/my-schedule`).
3. Click **Create** and copy the **Client ID** and **Client secret**.

## 4. Put the values in `server/.env`
Add these lines (they are also in `server/.env.example`). Never commit `server/.env` or share the secret in the
repository, pull requests or the group chat.

```
GOOGLE_CLIENT_ID=<the client ID, ends with .apps.googleusercontent.com>
GOOGLE_CLIENT_SECRET=<the client secret>
GOOGLE_REDIRECT_URI=http://localhost:5173/my-schedule
```

Restart the server (`npm run dev` in `server/`). The redirect URI here and in Google Cloud must match exactly.

## 5. Try it (and the evaluation demo)
The evaluation laptop needs internet access. Accounts come from `npm run seed:eval` (password: `SEED_PASSWORD`).

1. Log in as the normal student `khalid.khedr@student.guc.edu.eg` (processed standard schedule) or the advising student
   `mariam.khaled@student.guc.edu.eg` (processed advising schedule) and open **My schedule**.
2. Click **Sync to Google Calendar -> Connect Google Calendar**. Sign in with a test-user Google account. Google shows
   "Google hasn't verified this app" because the app is in Testing mode: click **Continue**, tick the calendar box, and
   **Continue** again.
3. You come back to My schedule. The dialog connects and adds your classes. Open https://calendar.google.com: every
   lecture, tutorial and lab repeats weekly (week A/B sessions every other week) for the teaching period, in Cairo time,
   with the course code and name, slot type, room and instructors.
4. **Sync now** again: the same events are updated, not copied. **Disconnect** removes the app's events and its access.
5. `ahmed.hassan@student.guc.edu.eg` has a schedule that is only Ready for Student Review: the button stays disabled,
   because only a processed schedule is synced.

## Problems
- **The dialog says sync is not set up**: `GOOGLE_CLIENT_ID` or `GOOGLE_CLIENT_SECRET` is missing in `server/.env`, or
  the server was not restarted.
- **`Error 400: redirect_uri_mismatch`** on Google's page: the redirect URI in Google Cloud and `GOOGLE_REDIRECT_URI`
  differ (check `http` vs `https`, the port, and a trailing slash).
- **`Error 403: access_denied`** / "has not completed the Google verification process": the Google account is not a test
  user (step 2.4).
- **"Your Google connection has expired. Connect again."**: in Testing mode Google ends the app's access after 7 days, or
  the student removed it at https://myaccount.google.com/permissions. Click **Connect again**. Connect again shortly
  before the evaluation so the access is fresh.
- **"Calendar access was not allowed"**: the calendar box on Google's consent page was not ticked. Connect again and tick it.
- Changing `JWT_SECRET` makes the saved tokens unreadable (they are encrypted with a key derived from it); students then
  connect again.
