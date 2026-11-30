# Silver Moon Auto

Website for an auto shop: customers create an account, log in, and book appointments from a calendar of the owner's availability. Each booking emails the shop (currently set to go to `NOTIFY_EMAIL`).

## What it does

- Customer accounts (register, log in, log out) with hashed passwords and cookie sessions
- Booking calendar that only shows open times; the same slot can't be double-booked
- Customers can see and cancel their own upcoming appointments
- Owner dashboard (`/admin`): upcoming appointments, weekly hours, appointment length, bays per slot, minimum notice, booking window, days off, shop info and service list
- Email to `NOTIFY_EMAIL` on every booking and cancellation (optional confirmation to the customer)

## Run it locally

Requires Node 22.13 or newer.

```bash
npm install
cp .env.example .env     # then edit it
npm start                # http://localhost:3000
npm test
```

On first start the owner account is created from `OWNER_EMAIL` and `OWNER_PASSWORD`. If no password is set, a random one is printed once in the server log. Log in at `/login`; the owner lands on `/admin`.

## Email

Set `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (and `MAIL_FROM`) in `.env`. For Gmail use `smtp.gmail.com`, port 587, and an App Password. With no SMTP settings, emails are printed to the server log so you can still test the flow.

To send bookings to the shop owner instead of you, change `NOTIFY_EMAIL`. To also confirm to customers, set `SEND_CUSTOMER_CONFIRMATION=true`.

## Deploying

This is a Node server with a SQLite file, so it needs a host that runs Node and has a persistent disk (Render, Railway, Fly.io, a small VPS). GitHub Pages alone cannot run it. Set the variables from `.env.example` on the host, set `NODE_ENV=production` (enables secure cookies, needs HTTPS), and point `DATA_DIR` at the persistent disk.

### Railway

1. New project, Deploy from GitHub repo, pick this repo.
2. Add a Volume mounted at `/data`, and set `DATA_DIR=/data`.
3. Set variables: `NODE_ENV=production`, `OWNER_EMAIL`, `OWNER_PASSWORD`, `NOTIFY_EMAIL`, `SHOP_TIMEZONE`, and the SMTP settings.
4. Settings, Networking, Generate Domain.

## Layout

- `server.js`: starts the server
- `src/`: `app.js` (routes), `schedule.js` (availability rules), `auth.js`, `mailer.js`, `db.js`
- `public/`: pages (`index`, `login`, `book`, `admin`), `css/`, `js/`
- `test/`: API tests (`npm test`)

## Ideas for later

- Password reset by email
- Multiple service types with different lengths
- Lunch breaks / split hours
- Reminder emails the day before
