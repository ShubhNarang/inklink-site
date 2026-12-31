(async () => {
  $("google").onclick = signIn;
  const user = await currentUser();
  $("signin").hidden = !!user;
  if (!user) return googleReady();
  const { data } = await db.rpc("is_admin");
  if (data !== true) return say("This page is only for the InkLink team.", true);
  $("review").hidden = false;
  load();
})();

async function load() {
  const { data, error } = await db.rpc("admin_writers");
  if (error) return say(error.message, true);
  const paths = data.map(w => w.sample_path).filter(Boolean);
  const signed = paths.length ? (await db.storage.from("samples").createSignedUrls(paths, 3600)).data || [] : [];
  const urls = new Map(signed.map(f => [f.path, f.signedUrl]));
  const waiting = data.filter(w => !w.approved), listed = data.filter(w => w.approved);
  $("waiting").replaceChildren(...(waiting.length ? waiting.map(w => card(w, urls)) : [el("p", "Nobody is waiting.", "empty")]));
  $("listed").replaceChildren(...(listed.length ? listed.map(w => card(w, urls)) : [el("p", "No approved writers yet.", "empty")]));
}

function card(w, urls) {
  const box = el("div", undefined, "item"), url = urls.get(w.sample_path);
  if (url) {
    const link = el("a");
    link.href = url; link.target = "_blank"; link.rel = "noopener";
    const img = el("img", undefined, "sample");
    img.src = url; img.alt = `Handwriting sample from ${w.name}`;
    link.append(img);
    box.append(link);
  }
  box.append(el("h3", w.name), el("p", `${w.course}, semester ${w.semester}`),
    el("p", `${w.pages_per_week || 0} pages a week · WhatsApp ${w.phone || "not given"}`, "small soft"));
  if (!url) box.append(el("p", "No photo to check, so this writer can't be approved.", "small soft"));

  const act = (label, action, cls, question) => {
    const b = el("button", label, cls);
    b.type = "button";
    b.onclick = async () => {
      if (question && !confirm(question)) return;
      b.disabled = true;
      const { error } = await db.rpc("admin_set_writer", { uid: w.id, action, seen: w.sample_path });
      say(error ? error.message : "Saved.", !!error);
      await load();
    };
    return b;
  };
  if (w.approved) box.append(act("Remove from list", "unlist", "link danger", `Hide ${w.name} from the writers list?`));
  else {
    if (url) box.append(act("Approve", "approve", "btn"));
    box.append(act("Reject", "reject", "link danger", `Reject ${w.name}? They would have to apply again.`));
  }
  return box;
}
