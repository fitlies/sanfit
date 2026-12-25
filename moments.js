// Moments: the shared family photo album. Everyone adds photos; everyone sees them.
import { S, sb, $, el, save, deleteLater, photo, uploadPhoto, loadMoments } from "./state.js";

export function renderMoments() {
  const grid = $("#moments-grid");
  if (!S.moments.length) { grid.replaceChildren(el("p", "none", "No photos yet. Add the first one.")); return; }
  grid.replaceChildren(...S.moments.map(momentTile));
}

function momentTile(m) {
  const tile = el("figure", "moment");
  tile.append(photo("family", m.path, m.caption || "Photo"));
  if (m.caption) tile.append(el("figcaption", "cap", m.caption));
  if (m.author === S.me) {
    const x = el("button", "mx", "×");
    x.setAttribute("aria-label", "Remove photo");
    x.onclick = () => deleteLater("moments", m.id, "Photo removed", async () => {
      if (!(await save(sb.from("moments").delete().eq("id", m.id)))) return false;
      await sb.storage.from("family").remove([m.path]).catch(() => {}); // your own upload; the delete policy covers it
      return true;
    }, loadMoments);
    tile.append(x);
  }
  return tile;
}

$("#moment-add").onclick = () => $("#moment-file").click();
$("#moment-file").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  const caption = $("#moment-caption").value.trim() || null;
  $("#moment-caption").value = "";
  for (const f of files) {
    const path = await uploadPhoto("family", S.me, f, 1600);
    if (!path) continue;
    await save(sb.from("moments").insert({ path, caption }));
  }
  loadMoments();
};
