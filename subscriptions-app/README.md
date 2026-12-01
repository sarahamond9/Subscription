# My Subscriptions: GitHub Pages + Supabase

## 1. Supabase (database and sign-in)
1. Create a project at supabase.com.
2. SQL Editor: paste all of `supabase/schema.sql` and press Run.
3. Authentication > Users > Add user > Create new user. Enter your email and a password, with auto-confirm ticked.
4. In the Authentication sign-in settings, turn off "Allow new users to sign up".
5. Copy the Project URL and the publishable key into `docs/config.js`.

Menu names can change slightly between dashboard versions.

## 2. GitHub Pages (hosting)
1. Push this whole folder to a **public** GitHub repository.
2. Repository Settings > Pages > Source: "Deploy from a branch", branch `main`, folder `/docs`, then Save.
3. After a minute your live link appears on that page (`https://yourname.github.io/repo-name/`).
Any other static host also works: publish the `docs` folder.

## 3. First use
Open your live link, sign in, choose **Import** and select `apps.json`.
Keep `apps.json` out of the `docs` folder: anything in there is public.

## Troubleshooting
- "Supabase is not set up yet": `config.js` is empty. Fill it in and redeploy.
- "relation does not exist" or "could not find the table": run the SQL.
- "permission denied": check the whole SQL file ran, including the grant lines.

## 4. Discord payment alerts (optional)
A scheduled GitHub job reads your list from Supabase every morning and posts to Discord.
It sends a message on the **due date** and exactly **remind_days days before**.

1. Discord: open your server, then Server Settings > Integrations > Webhooks > New Webhook. Pick a channel and copy the webhook URL.
2. Supabase: Settings > API Keys > create a **secret** key (`sb_secret_...`).
3. GitHub: push this whole folder to a repository (the `.github` folder must be at the top level).
   Repository Settings > Secrets and variables > Actions > New repository secret. Add three:
   `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `DISCORD_WEBHOOK_URL`.
4. Actions tab > "Payment alerts" > Run workflow, tick **test**, run. A test message should appear in Discord.

Keep both the webhook URL and the secret key out of `docs/` and out of your code. Anyone with the webhook URL can post to your channel, and the secret key bypasses all database protection.
Scheduled runs can start a few minutes late, and GitHub pauses scheduled jobs in a public repository after 60 days without activity.
