// Calendar: the family's shared events. Everyone sees and manages them.
import { monthGrid, monthLabel, localDate, dayLabel, fromLocalDate, eventWhen, occursOn } from "./lib.js";
import { S, sb, $, el, changed, save, deleteLater, loadEvents } from "./state.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const month = () => (S.calMonth ??= new Date(new Date().getFullYear(), new Date().getMonth(), 1));
const todayKey = () => localDate();
let evDateShown = null; // the date last written to #ev-date, so a manually typed date isn't clobbered

export function renderCalendar() {
  const m = month();
  $("#ev-title").textContent = monthLabel(m);
  const y = m.getFullYear(), mo = m.getMonth();
  $("#ev-grid").replaceChildren(
    ...WEEKDAYS.map((w) => el("span", "ev-head", w)),
    ...monthGrid(y, mo).flat().map((d) => dayCell(y, mo, d)),
  );
  const d = S.calDay ?? todayKey();
  if (d !== evDateShown) { $("#ev-date").value = d; evDateShown = d; }
  renderDay();
}

function dayCell(y, mo, d) {
  if (d == null) return el("span", "ev-day blank");
  const key = localDate(new Date(y, mo, d));
  const has = S.events.some((e) => occursOn(e, key));
  const cell = el("button", `ev-day${has ? " has" : ""}${key === todayKey() ? " today" : ""}${key === S.calDay ? " sel" : ""}`);
  cell.append(el("span", "ev-num", String(d)));
  if (has) cell.append(el("span", "ev-dot")); // never append null: Element.append(null) writes the text "null"
  cell.onclick = () => { S.calDay = key; changed(); };
  return cell;
}

function renderDay() {
  S.calDay ??= todayKey();
  const d = S.calDay;
  $("#ev-day-label").textContent = dayLabel(fromLocalDate(d));
  const list = S.events
    .filter((e) => occursOn(e, d))
    .sort((a, b) => Date.parse(a.when_at) - Date.parse(b.when_at));
  $("#ev-list").replaceChildren(...(list.length ? list.map(evRow) : [el("p", "none", "Nothing on this day.")]));
}

function evRow(e) {
  const row = el("div", "row");
  const main = el("span", "tmain");
  main.append(el("span", "ttitle", e.title));
  const when = eventWhen(e);
  const sub = [when, e.repeat === "week" ? "Every week" : null, e.note].filter(Boolean).join(" · ");
  main.append(el("span", "tsub", sub));
  row.append(main);
  const del = el("button", "del", "×");
  del.setAttribute("aria-label", `Remove "${e.title}"`);
  del.onclick = () => deleteLater("events", e.id, `Removed "${e.title}"`, () => save(sb.from("events").delete().eq("id", e.id)), loadEvents);
  row.append(del);
  return row;
}

$("#ev-prev").onclick = () => { S.calMonth = new Date(month().getFullYear(), month().getMonth() - 1, 1); S.calDay = null; changed(); };
$("#ev-next").onclick = () => { S.calMonth = new Date(month().getFullYear(), month().getMonth() + 1, 1); S.calDay = null; changed(); };
const showTimes = () => { $("#ev-times").hidden = $("#ev-allday").checked; $("#ev-err").hidden = true; };
$("#ev-allday").oninput = showTimes;
$("#ev-time").oninput = () => { $("#ev-err").hidden = true; };
$("#ev-end").oninput = () => { $("#ev-err").hidden = true; };

$("#ev-form").onsubmit = async (e) => {
  e.preventDefault();
  const title = $("#ev-title-input").value.trim();
  if (!title) return;
  const date = $("#ev-date").value || todayKey();
  const allDay = $("#ev-allday").checked;
  const time = $("#ev-time").value; // "HH:MM"
  const end = allDay ? "" : $("#ev-end").value;
  const when_at = allDay ? new Date(`${date}T00:00`).toISOString() : new Date(`${date}T${time || "00:00"}`).toISOString();
  let ends_at = null;
  if (end) {
    const endAt = new Date(`${date}T${end}`).toISOString();
    if (endAt <= when_at) { // an end before the start is a slip, not a next-day event
      $("#ev-err").textContent = "The end time has to be after the start time.";
      $("#ev-err").hidden = false;
      return;
    }
    ends_at = endAt;
  }
  const note = $("#ev-note").value.trim() || null;
  const repeat = $("#ev-repeat").checked ? "week" : null;
  if (await save(sb.from("events").insert({ title, when_at, ends_at, repeat, all_day: allDay, note }))) {
    $("#ev-form").reset();
    $("#ev-allday").checked = false;
    showTimes();
    loadEvents();
  }
};
