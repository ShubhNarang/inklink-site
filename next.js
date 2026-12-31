// Home page, under the price: sign up, or pick a writer and post without leaving the page.
(() => {
  const form = $("order");
  const pages = () => ({
    normal: Math.max(0, Math.floor(Number($("normal").value) || 0)),
    diagram: Math.max(0, Math.floor(Number($("diagram").value) || 0))
  });
  // app.js and this page read this back, so the count survives signing up.
  const keep = () => globalThis.sessionStorage?.setItem("pages", JSON.stringify(pages()));
  const local = date => new Date(date - date.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);

  // The deadline sets the price, so keep the calculator's "Needed" box in step with it.
  function retime() {
    const due = new Date(form.elements.due.value).getTime();
    if (!due) return;
    $("speed").value = tierFor(due);
    const [n, d] = RATES[tierFor(due)], p = pages();
    $("total").textContent = "₹" + (p.normal * n + p.diagram * d);
  }

  function writerChoice(id, name, detail) {
    const label = el("label", undefined, "writer"), radio = el("input"), words = el("span");
    Object.assign(radio, { type: "radio", value: id });
    radio.setAttribute("name", "writer");
    words.append(el("b", name), el("small", detail));
    label.append(radio, words);
    return label;
  }

  async function loadWriters(me) {
    const { data, error } = await db.rpc("writer_board");
    if (error) return say(error.message, true);
    const boxes = new Map();   // sample path -> writer box
    const rows = data.filter(w => w.id !== me).map(w => {
      const rating = w.ratings ? `${w.stars} of 5` : "Not rated yet";
      const box = writerChoice(w.id, w.name, `${w.course} · ${rating} · ${w.done} done`);
      if (w.sample_path) boxes.set(w.sample_path, { box, name: w.name });
      return box;
    });
    $("writers").replaceChildren(...(rows.length ? rows : [el("p", "No approved writers to select yet.", "small")]));
    if (!boxes.size) return;
    const signed = await db.storage.from("samples").createSignedUrls([...boxes.keys()], 3600);
    for (const f of signed.data || []) {
      const found = boxes.get(f.path);
      if (!found || !f.signedUrl) continue;
      const link = el("a", "See handwriting", "small");
      Object.assign(link, { href: f.signedUrl, target: "_blank", rel: "noopener" });
      found.box.append(link);
    }
  }

  async function post() {
    const f = form.elements, p = pages();
    const due = new Date(f.due.value).getTime();
    if (!(due >= Date.now() + 36e5)) return say("Pick a time at least 1 hour from now.", true);
    if (!p.normal && !p.diagram) return say("Add at least one page above.", true);
    const picked = $("pick").checked && [...$("writers").querySelectorAll('[name="writer"]')].find(r => r.checked);
    if ($("pick").checked && !picked) return say("Select a writer, or choose any available writer.", true);
    const { error } = await db.from("requests").insert({
      writer: picked ? picked.value : null,
      subject: f.subject.value.trim(),
      due_at: new Date(due).toISOString(),
      normal_pages: p.normal,
      diagram_pages: p.diagram,
      note: ""
    });
    if (error) return say(error.message, true);
    f.subject.value = "";
    say("Request posted. Chat and files open in My requests once a writer accepts.");
    $("mine").hidden = false;
  }

  (async () => {
    const me = await currentUser();
    if (!me) {
      $("join").hidden = false;
      $("google").onclick = async () => {
        keep();
        const { error } = await db.auth.signInWithOAuth({ provider: "google", options: { redirectTo: new URL("customer.html", location.href).href } });
        if (error) say(error.message, true);
      };
      return googleReady();
    }
    const { data: profile, error } = await db.from("profiles").select("is_customer").eq("id", me.id).maybeSingle();
    if (error) return say(error.message, true);
    if (!profile?.is_customer) {
      $("finish").hidden = false;
      $("finish").onclick = keep;
      return;
    }
    $("choose").hidden = false;
    $("choose").onclick = async () => {
      $("choose").hidden = true;
      form.hidden = false;
      const hours = [48, 20, 2.5][Number($("speed").value)];
      form.elements.due.value = local(new Date(Date.now() + hours * 36e5));
      retime();
      form.elements.due.oninput = retime;
      for (const id of ["normal", "diagram"]) $(id).addEventListener("input", retime);
      await loadWriters(me.id);
    };
    for (const id of ["any", "pick"]) $(id).onchange = () => { $("writers").hidden = !$("pick").checked; };
    onSubmit(form, post);
  })();
})();
