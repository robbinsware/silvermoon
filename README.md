# Silver Moon Auto

Appointment booking site for an auto shop, built on Firebase (free-tier friendly).

- **Customers** pick an open time on a calendar and enter name, email and phone. No account needed.
- **The owner** signs in at `/admin` to set weekly hours, appointment length, days off, shop info and services, and to see or cancel appointments.
- **Every booking (and cancellation) emails `NOTIFY_EMAIL`** through a Cloud Function.

Pieces: Firebase Hosting (the site), Firestore (data), Firebase Auth (owner login only), Cloud Functions (email).

## How double-booking is prevented

Each booked time is stored as its own document named `date_time_bay` (for example `2026-12-02_0900_1`). The database rules only allow *creating* that document, so a second person trying the same time is refused by the database itself. Customer details live in a separate `bookings` collection that only the owner can read; the public side only sees which times are taken.

## One-time setup

You need Node 22+ and the Firebase CLI (`npm install` installs it locally; use `npx firebase ...`).

1. **Sign in and pick the project**
   ```bash
   npm install
   npx firebase login
   npx firebase use silvermoon-199e7
   ```
2. **Turn on the services** in the [Firebase console](https://console.firebase.google.com/project/silvermoon-199e7):
   - Build, Firestore Database: create a database (production mode, any US location).
   - Build, Authentication: Get started, enable the **Email/Password** provider.
   - Upgrade to the **Blaze** plan (needed for Cloud Functions). Usage this small stays at $0; add a budget alert for peace of mind.
3. **Register the web app** so Hosting can supply the site's Firebase settings automatically:
   ```bash
   npx firebase apps:create WEB "Silver Moon Auto"
   ```
4. **Email credentials** (Gmail with an [App Password](https://myaccount.google.com/apppasswords), not your normal password):
   ```bash
   npx firebase functions:secrets:set SMTP_USER   # the Gmail address that sends the emails
   npx firebase functions:secrets:set SMTP_PASS   # the 16-character App Password
   ```
   Bookings are emailed to `NOTIFY_EMAIL`, set in `functions/.env` (currently jrobb24@gmail.com). Change it to the shop owner's address later and redeploy.
5. **Deploy**
   ```bash
   npx firebase deploy
   ```
6. **Make yourself the owner**
   - Console, Authentication, Users, Add user: enter the owner's email and a password. Copy the **User UID**.
   - Console, Firestore Database, Start collection `admins`, Document ID = that UID, add any field (for example `ok` = true).
   - Open `/admin` on the site, sign in. The first sign-in saves default hours and services, which switches booking on. Then adjust hours, services, phone and address.

Site address: `https://silvermoon-199e7.web.app` (and `.firebaseapp.com`).

## Changing things later

- Hours, days off, services, shop info: the `/admin` dashboard.
- Code changes: edit, then `npx firebase deploy` (or `--only hosting`, `--only firestore:rules`, `--only functions`).
- If you change anything in `vendor-src/`, run `npm run build:vendor` to rebuild `public/vendor/firebase.js`.

## Tests

- `npm test`: scheduling logic.
- `npm run test:rules`: security rules, run against the Firestore emulator (needs Java; the emulator downloads on first run).

## Known limits

- Customers can't cancel online; they call or email the shop, and the owner cancels from the dashboard (which frees the time).
- Without accounts or a CAPTCHA, a bot could fill the calendar. If that happens, add Firebase App Check (reCAPTCHA) to Firestore.
- The rules enforce data shape, one booking per time and bay, and blocked dates. They don't re-check opening hours, so someone calling the database directly could book outside hours; the owner would see it and can cancel it.
