# SubTrack

Static subscription tracker for Netlify + Supabase. No build step.

## APIs used
1. **Supabase** (Auth + Postgres REST) – accounts and storage
2. **Frankfurter** – live exchange rates for the currency switcher
3. **Nager.Date** – Irish public holidays, flagged when a payment lands on one
4. **Google Favicon service** – service logos
5. **Web Notifications API** – payment reminders using each plan's `remind_days`

## Setup
1. Create a Supabase project, open **SQL Editor**, run `supabase/schema.sql`.
2. (Optional) Auth → Providers → Email: turn off "Confirm email" for quicker testing.
3. Put your Project URL and anon key in `config.js`.
4. Supabase → Auth → URL Configuration: add your Netlify URL as the Site URL.
5. Deploy: drag this folder into Netlify (app.netlify.com/drop) or push to Git and connect the repo. Publish directory is `.`.
6. Sign in, then press **Import apps.json** to load your seven subscriptions.
