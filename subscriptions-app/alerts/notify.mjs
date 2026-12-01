// Posts a Discord message for subscriptions that are due today or hit their reminder day.
// Runs on a schedule (see .github/workflows/payment-alerts.yml). Secrets come from the environment only.
import { createClient } from '@supabase/supabase-js';

const { SUPABASE_URL, SUPABASE_SECRET_KEY, DISCORD_WEBHOOK_URL, TODAY, DRY_RUN, TEST } = process.env;
for (const [k, v] of Object.entries({ SUPABASE_URL, SUPABASE_SECRET_KEY, DISCORD_WEBHOOK_URL })) {
  if (!v) { console.error(`Missing ${k}`); process.exit(1); }
}
if (!SUPABASE_SECRET_KEY.startsWith('sb_secret_') && !process.env.ALLOW_ANY_KEY) {
  console.error('SUPABASE_SECRET_KEY should start with sb_secret_'); process.exit(1);
}

const DAY = 864e5;
const parseDate = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  return m ? new Date(Date.UTC(+m[1], m[2] - 1, +m[3])) : null;
};
// Today's calendar date in Ireland, whatever time zone the runner uses
const today = parseDate(TODAY || new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin' }).format(new Date()));

// Same rule as the app: roll a past date forward, keeping the day of month (31 Jan -> 28 Feb -> 31 Mar)
function nextDue(s) {
  const a = parseDate(s.next_payment_date);
  let d = a;
  for (let n = 1; d < today; n++) {
    if (s.cycle === 'weekly') d = new Date(+a + 7 * n * DAY);
    else {
      const months = a.getUTCMonth() + n * (s.cycle === 'yearly' ? 12 : 1);
      const last = new Date(Date.UTC(a.getUTCFullYear(), months + 1, 0)).getUTCDate();
      d = new Date(Date.UTC(a.getUTCFullYear(), months, Math.min(a.getUTCDate(), last)));
    }
  }
  return d;
}
const money = (n, c) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: c }).format(n);
const nice = d => d.toLocaleDateString('en-IE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const plain = s => String(s).replace(/([\\*_~`|>@#\[\]()])/g, '\\$1');

async function post(body) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(DISCORD_WEBHOOK_URL, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    });
    if (res.status === 429 && attempt === 0) {
      const wait = Number((await res.json().catch(() => ({}))).retry_after) || 2;
      await new Promise(r => setTimeout(r, Math.min(wait, 30) * 1000)); continue;
    }
    if (!res.ok) throw new Error(`Discord returned ${res.status}`); // never print the webhook URL
    return;
  }
}
const embed = (title, description) => ({
  embeds: [{ title, description: description.slice(0, 4000), color: 0x112250 }],
  allowed_mentions: { parse: [] } // names can never ping anyone
});

if (TEST) {
  await post(embed('Test alert', 'Your Discord webhook works. Payment reminders will appear here.'));
  console.log('Test message sent'); process.exit(0);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const { data, error } = await supabase.from('subscriptions').select('*').order('next_payment_date');
if (error) { console.error(`Could not read subscriptions: ${error.message}`); process.exit(1); }

const lines = [];
for (const s of data) {
  const due = nextDue(s);
  if (!due) continue;
  const days = Math.round((due - today) / DAY);
  const remind = Number(s.remind_days) || 0;
  if (days !== 0 && !(remind > 0 && days === remind)) continue;
  const when = days === 0 ? '**due today**' : days === 1 ? 'due **tomorrow**' : `due in **${days} days**`;
  lines.push(`**${plain(s.name)}**: ${money(Number(s.price), s.currency)} ${s.cycle}, ${when} (${nice(due)})`);
}
console.log(`${data.length} subscription(s) checked, ${lines.length} alert(s)`);
if (!lines.length) process.exit(0);
const body = embed('Payments due', lines.join('\n'));
if (DRY_RUN) { console.log(JSON.stringify(body, null, 2)); process.exit(0); }
await post(body);
console.log('Sent to Discord');
