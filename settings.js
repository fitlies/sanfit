// Settings tab: profile photo, name, appearance, notifications, sign out. Drawn when you open the tab, not on every update.
import { b64urlToBytes } from "./lib.js";
import { VAPID_PUBLIC_KEY } from "./config.js";
import { S, sb, $, save, alertBox, loadPeople, fillAvatar, uploadPhoto, pref, setPref, phoneSubs } from "./state.js";
import "./export.js"; // the "Download everything" button

// ---------- profile photo ----------
function drawPhoto() {
  const me = S.people[S.me];
  fillAvatar($("#my-avatar"), me?.name, me?.avatar_path);
  $("#photo-remove").hidden = !me?.avatar_path;
}
$("#photo-change").onclick = () => $("#photo-file").click();
$("#photo-file").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) setPhoto(file);
};
$("#photo-remove").onclick = () => setPhoto(null);

// Saves the new photo (or none), then deletes the old file.
async function setPhoto(file) {
  const old = S.people[S.me]?.avatar_path;
  const path = file && (await uploadPhoto("avatars", S.me, file, 400));
  if (file && !path) return;
  if (!(await save(sb.from("profiles").update({ avatar_path: path ?? null }).eq("id", S.me)))) return;
  if (old) sb.storage.from("avatars").remove([old]);
  await loadPeople();
  drawPhoto();
}

// ---------- name, appearance, alerts ----------
$("#rename-form").onsubmit = async (e) => {
  e.preventDefault();
  if (await save(sb.from("profiles").update({ name: $("#my-name").value.trim() }).eq("id", S.me))) loadPeople();
};

// "On this day" can bring back a hard day, so it can be turned off (on this phone). diary.js reads the same setting.
$("#otd").onchange = (e) => setPref("onThisDay", e.target.checked ? "on" : "off");

$("#theme").onchange = (e) => {
  setPref("theme", e.target.value);
  applyTheme(); // defined in index.html so the theme is set before first paint
};

// The accent colour: changes the app at once (applyAccent is defined in index.html, before first paint).
$("#accent").onchange = (e) => {
  setPref("accent", e.target.value);
  applyAccent();
};

async function currentSub() {
  return "serviceWorker" in navigator ? (await navigator.serviceWorker.ready).pushManager?.getSubscription() : null;
}

// The phone can hold a working subscription the database no longer has (an old sign-out removed it, or a save
// failed), and then nobody gets sent anything. Put it back; saving the same subscription twice changes nothing.
export async function syncAlerts() {
  try {
    if (!S.me || !("PushManager" in window) || Notification.permission !== "granted") return;
    const sub = await currentSub();
    if (!sub) return;
    const { error } = await sb.from("push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON(), user_id: S.me });
    if (error) console.warn("alerts: could not save this phone's subscription:", error.message);
  } catch (err) { console.warn("alerts: check failed:", err?.message); } // quiet on purpose: it runs at every start
}

export async function renderSettings() {
  drawPhoto();
  $("#my-name").value = S.people[S.me]?.name ?? "";
  document.querySelector(`#theme input[value="${applyTheme()}"]`).checked = true;
  document.querySelector(`#accent input[value="${applyAccent()}"]`).checked = true;
  $("#otd").checked = pref("onThisDay") !== "off";
  const t = $("#push-text"), b = $("#push-btn");
  b.hidden = true;
  $("#push-test").hidden = $("#push-reset").hidden = true;
  if (!("PushManager" in window)) {
    // iPhone only allows alerts for apps opened from the Home Screen.
    t.textContent = "To get alerts, open Sanfit from your Home Screen. iPhone: in Safari tap Share, then Add to Home Screen. Android: in Chrome tap ⋮, then Install and create shortcut, then Install.";
  } else if (Notification.permission === "denied") {
    t.textContent = "Notifications are blocked. Turn them on in your phone's Settings, under Notifications for Sanfit (or Chrome).";
  } else if (Notification.permission === "granted" && (await currentSub())) {
    t.textContent = "On. You'll get alerts for new messages and to-dos.";
    $("#push-test").hidden = $("#push-reset").hidden = false;
  } else {
    t.textContent = "Get alerts for new messages, to-dos given to you, and to-dos that come due.";
    b.hidden = false;
  }
}

$("#push-btn").onclick = async () => {
  if ((await Notification.requestPermission()) !== "granted") return renderSettings();
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(VAPID_PUBLIC_KEY) });
    await save(sb.from("push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON(), user_id: S.me }));
  } catch (err) {
    alertBox(err);
  }
  renderSettings();
};

// A notification made on this phone, with no server involved: if it shows, the phone and the app are fine
// and the problem is on the way there (no saved subscription, or the phone's push service).
$("#push-test").onclick = async () => {
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification("Sanfit test", { body: "If you can see this, alerts can show on this phone.", icon: "icon-192.png", tag: "sanfit-test" });
  } catch (err) {
    alertBox(err);
  }
};

// Throw away this phone's alert subscription and make a fresh one.
$("#push-reset").onclick = async () => {
  try {
    for (const sub of await phoneSubs()) {
      await sb.from("push_subs").delete().eq("endpoint", sub.endpoint);
      await sub.unsubscribe().catch(() => {});
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(VAPID_PUBLIC_KEY) });
    await save(sb.from("push_subs").upsert({ endpoint: sub.endpoint, sub: sub.toJSON(), user_id: S.me }));
  } catch (err) {
    alertBox(err);
  }
  renderSettings();
};

// Alerts stop first, while you're still signed in; signing out then clears the phone (forgetThisPhone in state.js).
// Offline, signing out fails and keeps you signed in, so say so instead of doing nothing. Trying again is safe.
const signOut = async (scope) => { const { error } = await sb.auth.signOut({ scope }); if (error) alertBox(error); };
$("#signout").onclick = async () => {
  for (const sub of await phoneSubs()) await sb.from("push_subs").delete().eq("endpoint", sub.endpoint); // v1 and v2 alerts on this phone
  signOut("local"); // just this phone
};
$("#signout-all").onclick = async () => {
  if (!confirm("Sign out on every phone, this one too? You'll need your email and password to get back in.")) return;
  if (!(await save(sb.from("push_subs").delete().eq("user_id", S.me)))) return; // a lost phone stops getting message previews
  signOut("global"); // other phones sign out within the hour, when their sign-in next renews
};
