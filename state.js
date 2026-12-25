// Shared data and helpers. Loaders update S, then call changed() so the current screen redraws.
import { createClient } from "./vendor/supabase-js-2.120.1.js"; // a copy kept in the app: no outside server can change it (tools/build-supabase-js.sh)
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";
import { initial, fitSize, todosFor, splitMatches, snippetAround, dayLabel, timeLabel, unreadIds, mergeMessages, every } from "./lib.js";

// Sign-in is by password only: a link carrying someone else's session can't sign this phone into their account.
export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { detectSessionInUrl: false } });
export const $ = (s) => document.querySelector(s);
export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export const TICK = '<svg viewBox="0 0 16 11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M1 6l3 3 6-7"/></svg>';

export const S = {
  me: null, myEmail: "",
  people: {}, chats: [], messages: [], reactions: [], todos: [], games: [], moments: [], events: [],
  screen: "home",  // a <section> id in index.html: login, name-step, home, the five tabs, or chat, chat-info, diary-entry, game
  chatId: null,    // the open chat, on the chat and chat-info screens
  gameId: null,    // the open game, when screen is "game" ("phone:<kind>" for a game against the phone)
  todoChat: null,  // whose to-do list is showing
  assignee: "",    // who a new to-do is for ("" = anyone)
  calMonth: null,  // the month the calendar shows (a Date at the 1st); null = this month
};

let redraw = () => {}, keepTimer = null, forgetting = false;
export const onChange = (fn) => (redraw = fn);
export const changed = () => { redraw(); clearTimeout(keepTimer); keepTimer = setTimeout(keepCopy, 2000); };

// Opens a screen inside a tab (a chat, Chat info, a diary entry, a game). The entry being left remembers its
// screen, so back returns to wherever you came from (home cards or the list). See onpopstate in app.js.
export function open(screen) {
  const depth = history.state?.depth ?? 0;
  history.replaceState({ screen: S.screen, depth }, "");
  history.pushState({ screen, depth: depth + 1 }, "");
  S.screen = screen;
  changed();
}

// Small settings kept on this phone (theme, diary PIN, ...). Private browsing can block storage, so never throw.
export const pref = (key, fallback = null) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
export const setPref = (key, value) => { try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* this visit only */ } };

// ---------- a copy on this phone, so the app opens with no connection and fetches only what's new ----------
// Chats, messages, reactions, to-dos, games and names. The diary is not kept here: it needs a connection.
const KEPT = ["people", "chats", "messages", "reactions", "todos", "games", "events", "todoChat"];
const copyKey = () => `saved:${S.me}`;
function keepCopy() {
  if (forgetting || !S.me || !S.messages.length) return; // never write a copy back while (or after) the phone is being cleared
  try { localStorage.setItem(copyKey(), JSON.stringify(Object.fromEntries(KEPT.map((k) => [k, S[k]])))); } catch { /* storage full or blocked: next open just loads everything */ }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") keepCopy(); }); // closing the app doesn't wait
// Fills S from the copy on this phone. Returns true if there was one.
export function restoreCopy() {
  try {
    const copy = JSON.parse(localStorage.getItem(copyKey()));
    if (!copy) return false;
    Object.assign(S, copy);
    return true;
  } catch { return false; }
}
// Every alert subscription on this phone, from both Sanfit versions (/sanfit/ and /sanfit/v2/ each have their own).
export async function phoneSubs() {
  const regs = await navigator.serviceWorker?.getRegistrations?.().catch(() => []) ?? [];
  return (await Promise.all(regs.map((r) => r.pushManager?.getSubscription().catch(() => null)))).filter(Boolean);
}
// On sign-out, or when someone else signs in: remove every saved copy, diary PIN, cached photo and alert
// subscription from this phone. The page reloads straight after, so keepCopy stays off from here on.
export async function forgetThisPhone() {
  forgetting = true;
  clearTimeout(keepTimer);
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("saved:") || k.startsWith("diaryPin:")) localStorage.removeItem(k); } catch { /* nothing stored */ }
  await window.caches?.delete(PHOTO_CACHE).catch(() => {});
  for (const sub of await phoneSubs()) await sub.unsubscribe().catch(() => {}); // both versions, so Settings offers "Turn on" again
}

// ---------- who's who ----------
export const othersIn = (c) => (c.members ?? []).filter((e) => e !== S.myEmail);
export const otherEmail = (c) => othersIn(c)[0];
export const personByEmail = (e) => Object.values(S.people).find((p) => p.email === e);
// One other person: their name. A group chat: everyone else, "Sandy & Eliana". Email until they join.
export const chatName = (c) => othersIn(c).map((e) => personByEmail(e)?.name ?? e).join(" & ") || "Chat";
// A group chat has no single photo, so its circle shows initials.
export const chatPhoto = (c) => (othersIn(c).length === 1 ? personByEmail(othersIn(c)[0])?.avatar_path ?? null : null);
export const nameOf = (id) => (id === S.me ? "You" : S.people[id]?.name ?? "Someone");
export const snippet = (m) => (m?.body ? m.body.slice(0, 80) : m?.image_path ? "📷 Photo" : m?.audio_path ? "🎤 Voice note" : "");
export const unreadIn = (cid) => S.messages.filter((m) => m.chat_id === cid && m.sender !== S.me && !m.read_at).length;
// What's waiting for you: the tile badges and the home cards both count these.
export const myTodos = () => todosFor(S.todos, S.me);
export const myTurns = () => S.games.filter((g) => g.turn === S.me);

// A tappable list row: a title (text, or pieces from marked()), an optional grey line under it, and something on the right.
export function tapRow(title, sub, onclick, extra) {
  const b = el("button", "row glance-row");
  const main = el("span", "tmain"), t = el("span", "ttitle");
  t.append(...[].concat(title));
  main.append(t);
  if (sub) main.append(el("span", "tsub", sub));
  b.append(main);
  if (extra) b.append(extra);
  b.onclick = onclick;
  return b;
}
// The text with each match of q wrapped in <mark>.
export const marked = (text, q) => splitMatches(text, q).map(([part, hit]) => (hit ? el("mark", null, part) : part));
// A message search result: who or which chat, when, and the text around the match. Home search and Chat info share it.
// prefix: "You: " on your own messages in home search (Chat info already labels each one with who sent it).
export function hitRow(m, q, label, onclick, prefix = "") {
  const row = el("button", "hit");
  const top = el("span", "hit-top");
  top.append(el("b", null, label), el("span", null, `${dayLabel(m.created_at)}, ${timeLabel(m.created_at)}`));
  const text = el("span", "hit-text");
  text.append(prefix, ...marked(snippetAround(m.body, q), q));
  row.append(top, text);
  row.onclick = onclick;
  return row;
}

export function toast(text) {
  const s = $("#toast");
  s.hidden = false;
  s.textContent = text;
  clearTimeout(s.t);
  s.t = setTimeout(() => (s.hidden = true), 6000);
}
export function alertBox(error) {
  console.error(error);
  toast(`Didn't go through: ${error.message}. Check your connection and try again.`);
}

// Private pictures (chat, profile and diary photos). Each one downloads once, then opens from this phone.
// Every upload gets a new file name, so a saved copy never goes out of date.
// shortcut: the photo store only grows (until sign-out); prune old photos if phones start running low on space.
const PHOTO_CACHE = "sanfit-photos";
const urls = {};
export function fileUrl(bucket, path) {
  const key = `${bucket}/${path}`;
  urls[key] ??= mediaFromPhoneOrDownload(bucket, path, PHOTO_TYPES).then((u) => {
    if (!u) delete urls[key]; // try again next time
    return u;
  });
  return urls[key];
}
// A voice note as a playable link (audio types only; nothing else becomes a link on this site).
export function audioUrl(bucket, path) {
  const key = `${bucket}/${path}`;
  urls[key] ??= mediaFromPhoneOrDownload(bucket, path, AUDIO_TYPES).then((u) => {
    if (!u) delete urls[key]; // try again next time
    return u;
  });
  return urls[key];
}
async function mediaFromPhoneOrDownload(bucket, path, types) {
  const name = new URL(`photo/${bucket}/${path}`, location.href); // a label in the store, never fetched
  const store = await window.caches?.open(PHOTO_CACHE).catch(() => null);
  let res = await store?.match(name);
  if (!res) {
    const { data } = await sb.storage.from(bucket).createSignedUrl(path, 300);
    res = data && (await fetch(data.signedUrl).catch(() => null));
    if (!res?.ok) return null;
    await store?.put(name, res.clone()).catch(() => {});
  }
  const blob = await res.blob();
  // Only the right kind becomes a link; an SVG, HTML or other file could run code here if opened.
  return types.has(blob.type) ? URL.createObjectURL(blob) : null;
}
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"]);
const AUDIO_TYPES = new Set(["audio/webm", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/x-m4a", "audio/aac", "audio/mp4a-latm"]);

// A private photo as an <img>; tap it to see it full screen.
export function photo(bucket, path, alt = "") {
  const img = el("img");
  img.alt = alt;
  fileUrl(bucket, path).then((u) => u && (img.src = u));
  img.onclick = () => { if (img.src) { $("#viewer img").src = img.src; $("#viewer").hidden = false; } };
  return img;
}
$("#viewer").onclick = () => ($("#viewer").hidden = true);

// Shrinks a picked photo and uploads it under folder/. Returns its path, or null (the error is shown).
export async function uploadPhoto(bucket, folder, file, max) {
  const blob = await shrink(file, max); // keeps photos quick to load and the free storage lasting
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  return (await save(sb.storage.from(bucket).upload(path, blob, { contentType: blob.type || "image/jpeg" }))) ? path : null;
}

// Fills an avatar circle with someone's profile photo, or their initial while it loads or if they have none.
export function fillAvatar(box, name, path) {
  box.textContent = initial(name);
  box.dataset.path = path ?? "";
  if (path) fileUrl("avatars", path).then((u) => {
    if (!u || box.dataset.path !== path) return; // the circle moved on to someone else meanwhile
    const img = el("img");
    img.alt = "";
    img.src = u;
    box.replaceChildren(img);
  });
}

// Shrinks a picked photo to a JPEG at most `max` px on its longest side. Falls back to the original.
async function shrink(file, max) {
  try {
    const bmp = await createImageBitmap(file);
    const [w, h] = fitSize(bmp.width, bmp.height, max);
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    c.getContext("2d").drawImage(bmp, 0, 0, w, h);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no()), "image/jpeg", 0.82));
  } catch {
    return file;
  }
}

// Runs a Supabase write; shows the error if it fails. Returns true when it worked.
// A delete waits 6 seconds behind an Undo button, so one stray tap on a × can't lose anything the family shares.
// Closing or leaving the app sends it straight away; if that never arrives, the item simply comes back.
const deleting = new Set(); // "todos:12": hidden from every list, even if it reloads meanwhile
const kept = (table, rows) => rows.filter((r) => !deleting.has(`${table}:${r.id}`));
let sendWaiting = null; // sends the delete that still has its Undo showing
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") sendWaiting?.(); });

export function deleteLater(table, id, label, remove, reload) {
  sendWaiting?.(); // one Undo at a time
  const key = `${table}:${id}`;
  const at = S[table].findIndex((r) => r.id === id);
  if (at < 0) return;
  const row = S[table][at];
  deleting.add(key);
  S[table] = S[table].filter((r) => r.id !== id);
  changed();
  const bar = $("#undo"), button = bar.querySelector("button");
  const close = () => { clearTimeout(timer); sendWaiting = null; bar.hidden = true; };
  const putBack = () => {
    deleting.delete(key);
    if (!S[table].some((r) => r.id === id)) S[table] = [...S[table].slice(0, at), row, ...S[table].slice(at)];
    changed();
  };
  const send = async () => {
    close();
    if (await remove()) deleting.delete(key);
    else putBack();
    reload();
  };
  const timer = setTimeout(send, 6000);
  sendWaiting = send;
  bar.querySelector("span").textContent = label;
  button.onclick = () => { close(); putBack(); };
  bar.hidden = false;
  button.focus({ preventScroll: true });
}

export async function save(query) {
  const { error } = await query;
  if (error) alertBox(error);
  return !error;
}

// ---------- loading ----------
async function fetchRows(query, quiet = false) {
  const { data, error } = await query;
  if (!error) return data;
  if (quiet) return null; // a retry that already told the person
  if (navigator.onLine) alertBox(error);
  else toast("You're offline. Showing what's saved on this phone.");
  return null;
}
// A list that may pass 1,000 rows, read page by page, in the { data, error } shape fetchRows expects.
const allRows = (query) => every(query).then((data) => ({ data, error: null }), (error) => ({ data: null, error }));
export async function loadPeople(quiet = false) {
  const data = await fetchRows(sb.from("profiles").select("*"), quiet);
  if (!data) return false;
  S.people = Object.fromEntries(data.map((p) => [p.id, p]));
  changed();
}
export async function loadChats() {
  const data = await fetchRows(sb.from("chat_members").select("chat_id, email"));
  if (!data) return;
  const byId = {};
  for (const r of data) (byId[r.chat_id] ??= { id: r.chat_id, members: [] }).members.push(r.email);
  S.chats = Object.values(byId);
  S.todoChat ??= S.chats[0]?.id ?? null;
  changed();
}
// shortcut: the latest 500 messages across all chats are kept; add "load earlier" when history gets long.
export async function loadMessages() {
  const last = S.messages.at(-1);
  if (!last) {
    const data = await fetchRows(sb.from("messages").select("*").order("created_at", { ascending: false }).limit(500));
    if (!data) return;
    S.messages = data.reverse();
    return changed();
  }
  // Only what's new: messages from a minute before the last one we have (in case two landed together),
  // and read ticks on messages still unread here (your own, and others' that another phone of yours may have read).
  const since = new Date(Date.parse(last.created_at) - 60000).toISOString();
  const unread = unreadIds(S.messages);
  const [fresh, reads] = await Promise.all([
    fetchRows(sb.from("messages").select("*").gte("created_at", since).order("created_at", { ascending: false }).limit(500)), // the newest 500, if away long
    unread.length ? fetchRows(sb.from("messages").select("id, read_at").in("id", unread).not("read_at", "is", null)) : [],
  ]);
  if (!fresh || !reads) return;
  S.messages = mergeMessages(S.messages, fresh, reads);
  changed();
}
export async function loadReactions() {
  const data = await fetchRows(allRows(() => sb.from("reactions").select("*").order("message_id").order("user_id")));
  if (!data) return;
  S.reactions = data;
  changed();
}
export async function loadTodos() {
  const data = await fetchRows(allRows(() => sb.from("todos").select("*").order("created_at").order("id")));
  if (!data) return;
  S.todos = kept("todos", data);
  changed();
}
// The 20 most recent games at launch; on return, only games changed since (the database sets updated_at).
// shortcut: a game removed while you were away stays listed until the next launch.
export async function loadGames(onlyChanged = false) {
  const newest = onlyChanged && S.games.length ? new Date(Math.max(...S.games.map((g) => Date.parse(g.updated_at)))).toISOString() : null;
  const query = sb.from("games").select("*").order("updated_at", { ascending: false }).limit(20);
  const data = await fetchRows(newest ? query.gt("updated_at", newest) : query);
  if (!data) return;
  // Running games older than the 20 newest still count for the one-game rule, so load them too.
  const live = !newest ? (await fetchRows(sb.from("games").select("*").not("turn", "is", null), true)) ?? [] : [];
  const rows = [...data, ...live.filter((g) => !data.some((d) => d.id === g.id))];
  S.games = newest ? [...data, ...S.games.filter((g) => !data.some((d) => d.id === g.id))] : rows;
  changed();
}
// The shared family photo album, newest first.
export async function loadMoments() {
  const data = await fetchRows(allRows(() => sb.from("moments").select("*").order("created_at", { ascending: false }).order("id", { ascending: false })));
  if (!data) return;
  S.moments = kept("moments", data);
  changed();
}
// The family calendar: every event, soonest first.
export async function loadEvents() {
  const data = await fetchRows(allRows(() => sb.from("events").select("*").order("when_at").order("id")));
  if (!data) return;
  S.events = kept("events", data);
  changed();
}
