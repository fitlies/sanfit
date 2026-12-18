// Calendar: the family's shared events. Everyone sees and manages them.
import { monthGrid, monthLabel, localDate, dayLabel, timeLabel, fromLocalDate } from "./lib.js";
import { S, sb, $, el, changed, save, loadEvents } from "./state.js";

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
  const has = S.events.some((e) => localDate(new Date(e.when_at)) === key);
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
    .filter((e) => localDate(new Date(e.when_at)) === d)
    .sort((a, b) => Date.parse(a.when_at) - Date.parse(b.when_at));
  $("#ev-list").replaceChildren(...(list.length ? list.map(evRow) : [el("p", "none", "Nothing on this day.")]));
}

function evRow(e) {
  const row = el("div", "row");
  const main = el("span", "tmain");
  main.append(el("span", "ttitle", e.title));
  const when = e.all_day ? "All day" : timeLabel(e.when_at);
  main.append(el("span", "tsub", e.note ? `${when} · ${e.note}` : when));
  row.append(main);
  const del = el("button", "del", "×");
  del.setAttribute("aria-label", `Remove "${e.title}"`);
  del.onclick = async () => { if (await save(sb.from("events").delete().eq("id", e.id))) loadEvents(); };
  row.append(del);
  return row;
}

$("#ev-prev").onclick = () => { S.calMonth = new Date(month().getFullYear(), month().getMonth() - 1, 1); S.calDay = null; changed(); };
$("#ev-next").onclick = () => { S.calMonth = new Date(month().getFullYear(), month().getMonth() + 1, 1); S.calDay = null; changed(); };
$("#ev-allday").oninput = (e) => { $("#ev-time").hidden = e.target.checked; };

$("#ev-form").onsubmit = async (e) => {
  e.preventDefault();
  const title = $("#ev-title-input").value.trim();
  if (!title) return;
  const date = $("#ev-date").value || todayKey();
  const allDay = $("#ev-allday").checked;
  const time = $("#ev-time").value; // "HH:MM"
  const when_at = allDay ? new Date(`${date}T00:00`).toISOString() : new Date(`${date}T${time || "00:00"}`).toISOString();
  const note = $("#ev-note").value.trim() || null;
  if (await save(sb.from("events").insert({ title, when_at, all_day: allDay, note }))) {
    $("#ev-form").reset();
    $("#ev-allday").checked = false;
    $("#ev-time").hidden = false;
    loadEvents();
  }
};
