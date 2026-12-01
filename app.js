const $ = id => document.getElementById(id);
const info = $('info'), edit = $('edit'), form = $('form');
const store = {
  get(k){ try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';

// ---------- data ----------
const DAY = 864e5;
function parseDate(s){
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(s ?? '').trim());
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], m[2]-1, +m[3]));
  return d.getUTCMonth() === m[2]-1 ? d : null;
}
const iso = d => d.toISOString().slice(0,10);
const now = new Date();
const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
function clean(raw){
  const o = {};
  for (const [k,v] of Object.entries(raw)) o[k] = typeof v === 'string' ? v.trim() : v;
  const date = parseDate(o.next_payment_date || o.first_payment_date);
  const price = Number(o.price);
  const cycle = String(o.cycle || 'monthly').toLowerCase();
  if (!o.name || !date || !(price >= 0) || !['weekly','monthly','yearly'].includes(cycle)) return null;
  const currency = String(o.currency || 'EUR').toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  delete o.first_payment_date;
  delete o.id; delete o.user_id; delete o.created_at;
  return {...o, ...(raw.id ? {id: raw.id} : {}), price, cycle, currency, next_payment_date: iso(date), remind_days: Math.max(0, Number(o.remind_days) || 0)};
}
// Rolls a past date forward, keeping the original day of month (31 Jan -> 28 Feb -> 31 Mar)
function nextDue(s){
  const a = parseDate(s.next_payment_date);
  let d = a;
  for (let n = 1; d < today; n++){
    if (s.cycle === 'weekly') d = new Date(+a + 7*n*DAY);
    else {
      const months = a.getUTCMonth() + n * (s.cycle === 'yearly' ? 12 : 1);
      const last = new Date(Date.UTC(a.getUTCFullYear(), months+1, 0)).getUTCDate();
      d = new Date(Date.UTC(a.getUTCFullYear(), months, Math.min(a.getUTCDate(), last)));
    }
  }
  return d;
}
const load = data => (Array.isArray(data) ? data : data?.subscriptions || []).filter(x => x && typeof x === 'object').map(clean).filter(Boolean);
let subs = [];
let rates = null, holidays = {}, icons = {}, editing = null;

// ---------- APIs ----------
const APIS = {
  fx:  ['Frankfurter','Exchange rates'],
  hol: ['Nager.Date','Irish public holidays'],
  app: ['iTunes Search','App icons and App Store links'],
  wiki:['Wikipedia REST','Service summaries'],
  qr:  ['goQR.me','QR codes for websites']
};
const state = {};
function mark(k, ok){ state[k] = ok; drawStatus(); }
async function getJSON(url){
  const r = await fetch(url, {signal: AbortSignal.timeout(10000)});
  if (!r.ok) throw new Error(r.status);
  return r.json();
}
async function loadRates(){
  try {
    const d = await getJSON('https://api.frankfurter.dev/v1/latest?base=EUR');
    rates = {EUR:1, ...d.rates}; rates.date = d.date;
    const opts = Object.keys(rates).filter(k => k !== 'date').sort().map(c => `<option>${c}</option>`).join('');
    for (const el of [$('cur'), form.currency]){ const v = el.value; el.innerHTML = opts; el.value = v; }
    mark('fx', true);
  } catch { mark('fx', false); }
  render();
}
const asked = new Set();
async function loadHolidays(){
  const years = [...new Set(subs.map(s => nextDue(s).getUTCFullYear()))].filter(y => !asked.has(y));
  for (const y of years){
    asked.add(y);
    try {
      const list = await getJSON(`https://nagerholidays.com/api/v4/Holidays/IE/${y}`);
      for (const h of list) if (h.nationalHoliday !== false) holidays[h.date] = h.name;
      mark('hol', true);
    } catch { asked.delete(y); mark('hol', false); }
  }
  render();
}
// [App Store search term, text the result must contain, Wikipedia title]
const KNOWN = {
  'netflix':['Netflix','netflix','Netflix'],
  'spotify':['Spotify','spotify','Spotify'],
  'clue':['Clue period tracker','clue','Clue (mobile app)'],
  'setu gym':[null,null,'South East Technological University'],
  'disney plus':['Disney+','disney','Disney+'],
  'amazon prime':['Amazon Shopping','amazon','Amazon Prime'],
  'prime video':['Prime Video','prime video','Amazon Prime Video']
};
const lookup = s => KNOWN[s.name.toLowerCase()] || [s.name, s.name.split(' ')[0].toLowerCase(), s.name];
// fetch first; falls back to JSONP, which Apple's API also supports
function jsonp(url){
  return new Promise((ok, no) => {
    const cb = 'it' + Math.random().toString(36).slice(2), s = document.createElement('script');
    const done = () => { clearTimeout(t); s.remove(); delete window[cb]; };
    const t = setTimeout(() => { done(); no(); }, 10000);
    window[cb] = d => { done(); ok(d); };
    s.onerror = () => { done(); no(); };
    s.src = `${url}&callback=${cb}`; document.head.append(s);
  });
}
async function loadIcons(){
  for (const s of [...subs]){
    const [term, must] = lookup(s), key = s.name.toLowerCase();
    if (!term || key in icons) continue;
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=ie&entity=software&limit=5`;
    try {
      const d = await getJSON(url).catch(() => jsonp(url));
      const hit = d.results.find(r => r.trackName.toLowerCase().includes(must));
      icons[key] = hit ? {img: hit.artworkUrl100, link: hit.trackViewUrl, title: hit.trackName} : null;
      mark('app', true); render();
    } catch { mark('app', false); }
  }
  if (!state.app && Object.keys(icons).length) { state.app = 'cached'; drawStatus(); }
}
async function details(i){
  const s = subs[i], app = icons[s.name.toLowerCase()], site = safeUrl(s.website);
  $('infoBody').innerHTML = `<h2 style="margin-top:0">${esc(s.name)}</h2>
    <div id="wiki" class="mute">Loading Wikipedia summary…</div>
    ${app && safeUrl(app.link) ? `<p><a href="${esc(app.link)}" target="_blank" rel="noopener">${esc(app.title)} on the App Store</a></p>` : ''}
    ${site ? `<p><a href="${esc(site)}" target="_blank" rel="noopener">Manage on website</a></p>
    <img class="qr" id="qr" width="156" height="156" alt="QR code for ${esc(s.name)} website"><div class="mute">Scan to open on your phone</div>` : ''}`;
  info.showModal();
  if (site){
    const q = $('qr');
    q.onload = () => mark('qr', true); q.onerror = () => { mark('qr', false); q.alt = 'QR code unavailable'; };
    q.src = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(site)}`;
  }
  const box = $('wiki');
  try {
    const d = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(lookup(s)[2].replace(/ /g,'_'))}`);
    mark('wiki', true);
    box.innerHTML = d.type === 'disambiguation' ? 'Several Wikipedia pages share this name.' :
      `<b>${esc(d.title)}</b><br>${esc(d.extract)} <a href="${esc(safeUrl(d.content_urls?.desktop?.page))}" target="_blank" rel="noopener">Read on Wikipedia</a>`;
  } catch(e) {
    if (e.message === '404') { mark('wiki', true); box.textContent = 'No Wikipedia page found.'; }
    else { mark('wiki', false); box.textContent = 'Wikipedia is unavailable right now.'; }
  }
}

// ---------- display ----------
const monthly = s => s.price * ({weekly:52/12, monthly:1, yearly:1/12}[s.cycle]);
function convert(amount, from){
  const to = $('cur').value;
  if (from === to) return amount;
  return rates?.[from] && rates?.[to] ? amount / rates[from] * rates[to] : null;
}
const money = (n, c) => new Intl.NumberFormat('en-IE', {style:'currency', currency:c}).format(n);
const shown = (n, from) => { const v = convert(n, from); return v === null ? money(n, from) : money(v, $('cur').value); };
const nice = d => d.toLocaleDateString('en-IE', {weekday:'short', day:'numeric', month:'short', year:'numeric', timeZone:'UTC'});
const when = n => n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : `In ${n} days`;

function render(){
  $('today').textContent = nice(today) + (rates ? ` · ECB rates from ${rates.date}` : '');
  const rows = subs.map((s,i) => { const d = nextDue(s); return {s, i, d, days: Math.round((d - today)/DAY)}; }).sort((a,b) => a.d - b.d);
  let total = 0, skipped = 0, soon = 0; const cats = {};
  for (const {s, days} of rows){
    const m = convert(monthly(s), s.currency);
    if (m === null) skipped++; else { total += m; const c = s.category || 'Other'; cats[c] = (cats[c] || 0) + m; }
    const v = convert(s.price, s.currency);
    if (days <= 30 && v !== null) soon += v * (s.cycle === 'weekly' ? Math.floor((30-days)/7)+1 : 1);
  }
  const c = $('cur').value;
  $('totals').innerHTML = [['Average per month', total], ['Per year', total*12], ['Due in the next 30 days', soon]]
    .map(([l,v]) => `<div class="card"><div class="mute">${l}</div><div class="big">${money(v,c)}</div></div>`).join('');
  const notes = [];
  if (skipped) notes.push(`${skipped} subscription(s) left out of totals: no exchange rate available.`);
  const has = n => subs.some(s => s.name.toLowerCase() === n);
  if (has('amazon prime') && has('prime video')) notes.push('Possible double payment: Amazon Prime in Ireland already includes Prime Video. Check your bank statement for two separate charges.');
  $('alerts').innerHTML = notes.map(n => `<p class="badge" style="border-radius:10px;padding:10px 14px;font-size:14px">${esc(n)}</p>`).join('');
  $('upcoming').innerHTML = rows.slice(0,6).map(({s,d,days}) => `<div class="line"><div><b>${esc(s.name)}</b><div class="mute">${nice(d)} · ${when(days)}${holidays[iso(d)] ? ` · ${esc(holidays[iso(d)])} (public holiday)` : ''}</div></div><b>${shown(s.price,s.currency)}</b></div>`).join('') || 'Nothing yet.';
  $('list').innerHTML = rows.map(({s,i,d,days}) => {
    const app = icons[s.name.toLowerCase()];
    return `<article class="card sub"><div class="head"><div class="icon">${app && safeUrl(app.img) ? `<img src="${esc(app.img)}" alt="">` : esc(s.name[0])}</div><div><b>${esc(s.name)}</b><div class="mute">${esc(s.description)} · ${esc(s.category)}</div></div></div>
    <div><span class="big">${shown(s.price,s.currency)}</span> <span class="mute">${s.cycle}</span></div>
    <div class="mute">Next: ${nice(d)} (${when(days).toLowerCase()})</div>
    <div>${days <= s.remind_days ? '<span class="badge">Reminder active</span>' : ''}${holidays[iso(d)] ? '<span class="badge">Public holiday</span>' : ''}</div>
    <div class="row" style="margin-top:10px"><button data-a="info" data-i="${i}">Details</button><button data-a="edit" data-i="${i}">Edit</button><button data-a="del" data-i="${i}">Delete</button></div></article>`;
  }).join('');
  const max = Math.max(...Object.values(cats), 1);
  $('cats').innerHTML = Object.entries(cats).sort((a,b) => b[1]-a[1]).map(([k,v]) => `<div style="margin-bottom:10px"><div class="row between"><span>${esc(k)}</span><b>${money(v,c)}</b></div><div class="bar" style="width:${v/max*100}%"></div></div>`).join('') || 'Nothing yet.';
}
function drawStatus(){
  $('status').innerHTML = Object.entries(APIS).map(([k,[n,what]]) => {
    const v = state[k];
    const t = v === true ? '✅ Working' : v === false ? '⚠️ Unavailable' : v === 'cached' ? '💾 Saved result' : (k === 'wiki' || k === 'qr') ? 'Open Details to use' : 'Waiting…';
    return `<div class="line"><div><b>${n}</b><div class="mute">${what}</div></div><span>${t}</span></div>`;
  }).join('');
}
function changed(){ render(); loadHolidays(); loadIcons(); }

// ---------- storage: Supabase when configured, otherwise this browser ----------
const cfg = window.APP_CONFIG || {};
const configured = Boolean(cfg.SUPABASE_URL || cfg.SUPABASE_PUBLISHABLE_KEY);
let db = null, userId = null, busy = false;
const FIELDS = ['name','website','description','category','price','currency','cycle','next_payment_date','remind_days'];
const toRow = s => Object.fromEntries(FIELDS.map(f => [f, s[f] ?? (f === 'remind_days' ? 0 : '')]));
const say = text => { $('msg').textContent = text || ''; $('msg').hidden = !text; };
const check = ({data, error}) => { if (error) throw error; return data; };
const fromDb = rows => load(rows.map(r => ({...r, price: Number(r.price)})));
async function fetchSubs(){
  return fromDb(check(await db.from('subscriptions').select('*').order('created_at')));
}
// Runs one write, then shows what is really stored
async function write(action){
  if (busy) return false;
  busy = true; say('');
  const owner = userId;
  try {
    const next = await action();
    if (owner !== userId) return false;
    subs = next; changed(); return true;
  } catch (e) { say(`Could not save: ${e.message}`); return false; }
  finally { busy = false; }
}
function local(next){ store.set('subs.v1', next); return next; }
const saveItem = (item, old) => write(async () => {
  if (!db) return local(old ? subs.map(s => s === old ? item : s) : [...subs, item]);
  const q = db.from('subscriptions');
  check(await (old ? q.update(toRow(item)).eq('id', old.id).select().single() : q.insert(toRow(item))));
  return fetchSubs();
});
const removeItem = item => write(async () => {
  if (!db) return local(subs.filter(s => s !== item));
  check(await db.from('subscriptions').delete().eq('id', item.id));
  return fetchSubs();
});
const replaceAll = items => write(async () => {
  if (!db) return local(items);
  check(await db.rpc('replace_subscriptions', {items: items.map(toRow)}));
  return fetchSubs();
});

function view(signedIn){
  $('login').hidden = signedIn; $('app').hidden = !signedIn; $('tools').hidden = !signedIn;
  $('out').hidden = !(signedIn && db);
}
async function onSession(session){
  const id = session?.user?.id || null;
  if (id && id === userId) return;
  userId = id; subs = []; icons = {}; say(''); render(); info.close(); edit.close();
  view(false);
  if (!id) return;
  try {
    const list = await fetchSubs();
    if (userId !== id) return;
    subs = list; $('login').reset(); view(true); changed();
    if (!subs.length) say('Your list is empty. Choose Import and select your apps.json file.');
  } catch (e) { userId = null; say(`Could not load your list: ${e.message}`); }
}
function start(){
  drawStatus(); loadRates();
  if (!configured){
    $('where').textContent = 'Supabase is not set up yet, so your list is saved in this browser only.';
    subs = load(store.get('subs.v1') || []); view(true); changed();
    if (!subs.length) say('Choose Import and select your apps.json file.');
    return;
  }
  $('where').textContent = 'Your list is saved in your Supabase database.';
  const key = cfg.SUPABASE_PUBLISHABLE_KEY || '';
  if (key.startsWith('sb_secret_')) return say('config.js contains a SECRET key. Remove it, revoke it in Supabase, and use the publishable key.');
  if (!window.supabase) return say('The Supabase library did not load. Check your connection and reload.');
  try { db = window.supabase.createClient(cfg.SUPABASE_URL, key); }
  catch (e) { return say(`Check config.js: ${e.message}`); }
  view(false);
  // setTimeout: Supabase calls must not run inside this callback
  db.auth.onAuthStateChange((_event, session) => setTimeout(() => onSession(session), 0));
}

// ---------- actions ----------
function openForm(i){
  editing = i >= 0 ? subs[i] : null; form.reset();
  if (editing){
    const s = editing;
    if (![...form.currency.options].some(o => o.value === s.currency)) form.currency.add(new Option(s.currency));
    for (const el of form.elements) if (el.name) el.value = s[el.name] ?? '';
  } else form.next_payment_date.value = iso(today);
  edit.showModal();
}
$('list').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +b.dataset.i;
  if (b.dataset.a === 'info') details(i);
  else if (b.dataset.a === 'edit') openForm(i);
  else if (confirm(`Delete ${subs[i].name}?`)) removeItem(subs[i]);
};
$('add').onclick = () => openForm(-1);
$('closeInfo').onclick = () => info.close();
$('closeEdit').onclick = () => edit.close();
form.onsubmit = async e => {
  e.preventDefault();
  const item = clean(Object.fromEntries(new FormData(form)));
  if (!item) return alert('Please check the name, price and date.');
  const old = editing; edit.close();
  await saveItem(item, old);
};
$('login').onsubmit = async e => {
  e.preventDefault(); say('');
  if (!db) return;
  const f = new FormData(e.target);
  const {error} = await db.auth.signInWithPassword({email: f.get('email'), password: f.get('password')});
  if (error) say(`Sign-in failed: ${error.message}`);
};
$('out').onclick = async () => { const {error} = await db.auth.signOut({scope:'local'}); if (error) say(error.message); };
$('cur').onchange = render;
$('imp').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const items = load(JSON.parse(await f.text()));
    if (!items.length) throw 0;
    if (confirm(`Replace your list with ${items.length} subscription(s)?`)) await replaceAll(items);
  } catch { alert('That file has no valid subscriptions.'); }
  e.target.value = '';
};
$('exp').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({subscriptions: subs.map(({id, ...s}) => s)}, null, 2)], {type:'application/json'}));
  a.download = 'apps.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

start();
