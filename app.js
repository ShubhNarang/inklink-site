let me, profile, names = {}, blocked = [];
const logs = new Map();    // request id -> chat box, for live messages
const drafts = new Map();  // request id -> unsent text, kept when the list redraws
const fileLists = new Map();  // request id -> redraws that request's shared files
const SHARED = "Shared a file: ";  // chat line that tells the other side to redraw
const form = $("new");
const SPEEDS = ["ASAP", "Within 24 hours", "1–2 days"];
let writers = [], readyBy = 2;   // gallery cards, and the slowest availability to show

(async () => {
  $("google").onclick = signIn;
  $("out").onclick = signOut;
  for (const [id, limit] of [["when-all", 2], ["when-asap", 0], ["when-day", 1]]) $(id).onclick = () => {
    readyBy = limit;
    for (const other of ["when-all", "when-asap", "when-day"]) $(other).setAttribute("aria-pressed", String(other === id));
    arrange();
  };
  $("sort").onchange = arrange;
  me = await currentUser();
  if (!me) { $("welcome").hidden = false; return googleReady(); }

  const { data, error } = await db.from("profiles").select("*").eq("id", me.id).maybeSingle();
  if (error) return say(error.message, true);
  if (!data) { $("welcome").hidden = false; return say("Choose one of the two options to finish signing up."); }
  profile = data;
  $("pending").hidden = !(profile.is_writer && !profile.approved);
  $("tabs").hidden = false;
  addEventListener("hashchange", show);
  show();

  if (profile.is_customer) {
    form.hidden = false;
    $("work").classList.remove("solo");
    onSubmit(form, post);
    form.oninput = price;
    for (const id of ["any", "pick"]) $(id).onchange = () => { $("writers").hidden = !$("pick").checked; };
    const soon = new Date(Date.now() + 48 * 36e5);
    form.elements.due.value = new Date(soon - soon.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    const kept = JSON.parse(globalThis.sessionStorage?.getItem("pages") || "null");   // counted on the home page
    if (kept) {
      form.elements.normal_pages.value = kept.normal;
      form.elements.diagram_pages.value = kept.diagram;
      globalThis.sessionStorage.removeItem("pages");
    }
    price();
  }
  if (profile.is_writer) {   // already one: the same box edits their details
    $("invite").textContent = "Your writer details";
    $("invitenote").textContent = "Update your sample page or how fast you finish.";
    $("invitebtn").textContent = "Edit my details";
  }
  $("delete").onclick = removeAccount;
  db.rpc("is_admin").then(({ data }) => { $("admin").hidden = data !== true; });
  db.rpc("is_owner").then(({ data }) => { $("owner").hidden = data !== true; });
  $("myname").textContent = profile.name || "Your account";
  $("myface").textContent = (profile.name || "?").charAt(0).toUpperCase();
  $("myinfo").textContent = [profile.course, profile.semester && `semester ${profile.semester}`,
    [profile.is_customer && "Customer", profile.is_writer && "Writer"].filter(Boolean).join(" and ")].filter(Boolean).join(" · ");
  $("hello").textContent = `Hi, ${(profile.name || "there").split(" ")[0]}`;

  db.channel("live")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, p => {
      addMessage(p.new);
      if (p.new.body.startsWith(SHARED)) fileLists.get(p.new.request_id)?.();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "requests" }, () => load())
    .subscribe();
  await refresh();
})();

function show() {
  const name = ["writers", "account"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "requests";
  for (const view of document.querySelectorAll("[data-view]")) view.hidden = view.dataset.view !== name;
  $("greet").hidden = name !== "requests";
  for (const a of $("tabs").children) a.toggleAttribute("aria-current", false);
  $("tabs").querySelector(`[href="#${name}"]`).setAttribute("aria-current", "page");
}

async function refresh() {
  const board = loadBoard();   // does not depend on the block list
  const { data } = await db.from("blocks").select("blocked");
  blocked = (data || []).map(b => b.blocked);
  await Promise.all([board, load()]);
  await loadBlocked();   // needs the names the two loads collect
}

function price() {
  const f = form.elements;
  const due = new Date(f.due.value).getTime();
  if (!due) return;
  if (due < Date.now() + 36e5) {   // the database refuses these
    $("price").textContent = "";
    $("tier").textContent = "Pick a time at least 1 hour from now.";
    return;
  }
  const tier = tierFor(due);
  const [n, d] = RATES[tier];
  $("price").textContent = "₹" + ((Number(f.normal_pages.value) || 0) * n + (Number(f.diagram_pages.value) || 0) * d);
  $("tier").textContent = `Price for work needed ${TIERS[tier]}.`;
}

const update = () => price();   // estimate.js calls this after filling in the pages
const choices = () => [...$("writers").querySelectorAll('[name="writer"]')];

async function post() {
  const f = form.elements;
  const picked = $("pick").checked && choices().find(r => r.checked);
  if ($("pick").checked && !picked) return say("Select a writer, or choose any available writer.", true);
  const { error } = await db.from("requests").insert({
    writer: picked ? picked.value : null,
    subject: f.subject.value.trim(),
    due_at: new Date(f.due.value).toISOString(),
    normal_pages: Number(f.normal_pages.value),
    diagram_pages: Number(f.diagram_pages.value),
    note: f.note.value.trim()
  });
  if (error) return say(error.message, true);
  say("Request posted.");
  f.subject.value = ""; f.note.value = "";
  load();
}

function button(label, action, cls = "btn") {
  const b = el("button", label, cls);
  b.type = "button";
  b.onclick = action;
  return b;
}

async function loadBoard() {
  const { data, error } = await db.rpc("writer_board");
  if (error) return say(error.message, true);
  const paths = data.map(w => w.sample_path).filter(Boolean), boxes = new Map();   // sample path -> writer box
  const chosen = choices().find(r => r.checked)?.value, options = [];
  const rows = data.map(w => {
    names[w.id] = w.name;
    const box = el("div", undefined, "item writercard");
    const ready = w.ready_in ?? 2;
    const rating = w.ratings ? `${w.stars} of 5 (${w.ratings})` : "Not rated yet";
    const shot = button("No sample photo", null, "shot");   // every card keeps the same shape
    const tags = el("p", undefined, "facts");
    tags.append(...[w.ratings ? `★ ${rating}` : rating, `${w.done} done`, SPEEDS[ready], w.diagrams && "Diagrams"].filter(Boolean).map(t => el("span", t)));
    const about = el("div", undefined, "about"), words = el("div", undefined, "words");
    words.append(el("h3", w.name), el("p", `${w.course}, semester ${w.semester}`, "soft"), tags);
    about.append(face(w.name), words);
    box.append(shot, about);
    let choice;
    if (w.id !== me.id) {
      choice = writerChoice(w.id, w.name, `${w.course} · ${rating} · ${SPEEDS[ready]}`);
      choice.children[0].checked = w.id === chosen;
      options.push(choice);
    }
    if (w.sample_path) boxes.set(w.sample_path, { shot, choice, name: w.name });
    if (w.id !== me.id) {
      if (profile.is_customer) {
        const give = button("", () => pick(w.id));
        give.replaceChildren(el("span", "Give "), el("span", "this writer the ", "wide"), el("span", "work"));
        about.append(give);
      }
    }
    return box;
  });
  $("writers").replaceChildren(...(options.length ? options : [el("p", "No approved writers to select yet.", "small")]));
  writers = data.map((w, i) => ({ w, box: rows[i] }));
  arrange();
  if (paths.length) addSamples(paths, boxes);   // not awaited: the board shows first
}

// Shows the gallery cards that are quick enough, in the chosen order.
function arrange() {
  const by = $("sort").value === "done" ? (a, b) => b.w.done - a.w.done
    : (a, b) => (b.w.stars || 0) - (a.w.stars || 0) || b.w.ratings - a.w.ratings;
  const shown = writers.filter(c => (c.w.ready_in ?? 2) <= readyBy).sort(by).map(c => c.box);
  const none = writers.length ? "No writer can finish that fast yet. Try All." : "No approved writers yet. You can still post a request.";
  $("board").replaceChildren(...(shown.length ? shown : [el("p", none, "empty")]));
}

async function addSamples(paths, boxes) {
  const signed = await db.storage.from("samples").createSignedUrls(paths, 3600);
  for (const f of signed.data || []) {
    const found = boxes.get(f.path);
    if (!found || !f.signedUrl) continue;
    const img = el("img");
    img.src = f.signedUrl;
    img.alt = `Handwriting sample from ${found.name}`;
    img.loading = "lazy";
    found.shot.replaceChildren(img, el("span", "Tap to enlarge"));
    found.shot.onclick = () => {
      $("zoomed").src = f.signedUrl;
      $("zoomed").alt = img.alt;
      $("zoom").showModal();
    };
    if (found.choice) {
      const link = el("a", "See handwriting", "small");
      Object.assign(link, { href: f.signedUrl, target: "_blank", rel: "noopener" });
      found.choice.append(link);
    }
  }
}

function pick(id) {
  $("pick").checked = true;
  $("writers").hidden = false;
  for (const radio of choices()) radio.checked = radio.value === id;
  location.hash = "requests";
  show();   // hashchange fires later, and a hidden field cannot take focus
  form.elements.subject.focus();
}

let loading = 0;
async function load() {
  const turn = ++loading;
  const { data, error } = await db.from("requests").select("*").order("created_at", { ascending: false });
  if (error) return say(error.message, true);
  const ids = [...new Set(data.flatMap(r => [r.customer, r.writer]).filter(Boolean))];
  const [people, rated] = await Promise.all([
    db.from("profiles").select("id,name").in("id", ids),
    db.from("ratings").select("request_id").eq("rater", me.id)
  ]);
  if (turn !== loading) return;   // a newer load is already running
  for (const p of people.data || []) names[p.id] = p.name;
  const done = new Set((rated.data || []).map(r => r.request_id));
  logs.clear();
  const count = status => data.filter(r => r.status === status).length;
  $("stats").textContent = `${count("open")} open · ${count("accepted")} in progress · ${count("done")} done`;
  $("list").replaceChildren(...data.map(r => card(r, done.has(r.id))));
  if (!data.length) $("list").append(el("p", profile.is_customer ? "Nothing yet. Your first request will show up here." : "No open work right now. New requests appear here on their own.", "empty"));
}

async function call(fn, args) {
  const { error } = await db.rpc(fn, args);
  say(error ? error.message : "", !!error);
  refresh();
}

const face = name => el("span", (name || "?").trim().charAt(0).toUpperCase(), "face");

function card(r, rated) {
  const mine = r.customer === me.id;
  const other = mine ? r.writer : r.customer;
  const who = other ? names[other] || (mine ? "Your writer" : "A student") : "";
  const box = el("div", undefined, "item ticket");
  const head = el("div", undefined, "head"), title = el("div", undefined, "title"), money = el("div", undefined, "money");
  title.append(el("h3", r.subject || "Writing"),
    el("p", mine ? `Writer: ${r.writer ? who : "any available"}` : `For: ${who}`, "soft"));
  money.append(el("strong", `₹${r.price}`), el("span", r.status, "status " + r.status));
  head.append(title, money);
  box.append(head);

  if (r.status !== "cancelled") {
    const reached = { open: 1, accepted: 2, done: 3 }[r.status];
    const track = el("ol", undefined, "track");
    track.append(...["Posted", "Accepted", "Done"].map((step, i) => el("li", step, i < reached ? "on" : "")));
    box.append(track);
  }

  const due = r.due_at ? "Due " + new Date(r.due_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : TIERS[r.speed];
  const facts = el("p", undefined, "facts");
  facts.append(el("span", `${r.normal_pages} normal`), el("span", `${r.diagram_pages} diagram`), el("span", due));
  box.append(facts);
  if (r.note) box.append(el("p", r.note, "note"));

  const actions = el("div", undefined, "doing");
  if (!mine && r.status === "open" && profile.approved) actions.append(button("Accept", () => call("accept_request", { rid: r.id })));
  if (mine && r.status === "open") actions.append(button("Cancel request", () => call("finish_request", { rid: r.id, outcome: "cancelled" }), "link"));
  if (r.writer === me.id && r.status === "open") actions.append(button("Decline", () => call("finish_request", { rid: r.id, outcome: "cancelled" }), "link"));

  if (r.status === "accepted" || r.status === "done") {
    const isBlocked = blocked.includes(other);
    const panel = el("details", undefined, "chat");
    panel.toggleAttribute("open", r.status === "accepted");
    const bar = el("summary");
    bar.append(face(who), el("span", other ? `Chat with ${who}` : "Chat and files"));
    panel.append(bar, ...chat(r.id, isBlocked));
    box.append(panel);
    if (mine && r.status === "accepted") actions.append(button("I got the work", () => call("finish_request", { rid: r.id, outcome: "done" })));
    if (r.status === "accepted") actions.append(button("Cancel this work", () => {
      if (confirm("Cancel this work? The chat will close.")) call("finish_request", { rid: r.id, outcome: "cancelled" });
    }, "link danger"));
    if (r.status === "done" && other && !rated) actions.append(rating(r.id, other));
    if (mine && r.status === "done" && r.writer && !isBlocked) actions.append(button("Ask again", () => pick(r.writer), "link"));
    actions.append(button("Report", async () => {
      const reason = prompt("What went wrong?");
      if (!reason) return;
      const { error } = await db.from("reports").insert({ request_id: r.id, reason });
      say(error ? error.message : "Report sent to the team.", !!error);
    }, "link danger"));
    if (other && !isBlocked) actions.append(button("Block", async () => {
      if (!confirm(`Block ${names[other] || "this person"}? Neither of you will be able to message the other.`)) return;
      const { error } = await db.from("blocks").insert({ blocked: other });
      say(error ? error.message : "Blocked. You can undo this in Account.", !!error);
      refresh();
    }, "link danger"));
  }
  if (actions.children.length) box.append(actions);
  return box;
}

// The shared files of one request, and the button that adds to them.
function files(id) {
  const list = el("div", undefined, "shared");
  const label = el("label", undefined, "attach");
  const input = el("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp,application/pdf";
  input.setAttribute("aria-label", "Share a photo or PDF (up to 10 MB)");
  label.append(el("span", "+"), input);
  const draw = async () => {
    const found = await db.storage.from("files").list(String(id));
    const paths = (found.data || []).map(f => `${id}/${f.name}`);
    if (!paths.length) return;
    const signed = await db.storage.from("files").createSignedUrls(paths, 3600);
    list.replaceChildren(...(signed.data || []).map(f => {
      const a = el("a", f.path.split("/")[1].replace(/^\d+-/, ""));
      a.href = f.signedUrl; a.target = "_blank"; a.rel = "noopener";
      return a;
    }));
  };
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return say("The file must be under 10 MB.", true);
    say("Uploading…");
    const name = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
    const { error } = await db.storage.from("files").upload(`${id}/${Date.now()}-${name}`, file);
    say(error ? error.message : "File shared.", !!error);
    input.value = "";
    draw();
    if (error) return;
    const sent = await db.from("messages").insert({ request_id: id, body: SHARED + name }).select().single();
    if (sent.data) addMessage(sent.data);   // the file is shared even if this line fails
  };
  fileLists.set(id, draw);
  draw();
  return { list, label };
}

function chat(id, isBlocked) {
  const { list, label } = files(id);
  const log = el("div", undefined, "log");
  logs.set(id, log);
  db.from("messages").select("*").eq("request_id", id).order("id").then(({ data }) => (data || []).forEach(addMessage));
  if (isBlocked) return [list, log];
  const send = el("form", undefined, "row");
  const input = el("input");
  input.maxLength = 1000; input.required = true; input.placeholder = "Message";
  input.setAttribute("aria-label", "Message");
  input.value = drafts.get(id) || "";
  input.oninput = () => drafts.set(id, input.value);
  send.append(input, el("button", "Send", "btn"));
  onSubmit(send, async () => {
    const body = input.value.trim();
    if (!body) return;
    const { data, error } = await db.from("messages").insert({ request_id: id, body }).select().single();
    if (error) return say(error.message, true);
    input.value = "";
    drafts.delete(id);
    addMessage(data);
  });
  const composer = el("div", undefined, "composer");
  composer.append(label, send);
  return [list, log, composer];
}

function addMessage(m) {
  const log = logs.get(m.request_id);
  if (!log || log.querySelector(`[data-id="${m.id}"]`)) return;
  const mine = m.sender === me.id;
  const line = el("p", mine ? m.body : `${names[m.sender] || "Them"}: ${m.body}`, mine ? "me" : "");
  line.dataset.id = m.id;
  if (m.created_at) line.setAttribute("data-time", new Date(m.created_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }));
  log.append(line);
  log.scrollTop = log.scrollHeight;
}

function rating(id, ratee) {
  const f = el("form", undefined, "row");
  const stars = el("select");
  stars.required = true;
  stars.setAttribute("aria-label", "Stars");
  for (const [value, text] of [["", "Rate them"], [5, "5, great"], [4, "4, good"], [3, "3, okay"], [2, "2, poor"], [1, "1, bad"]]) {
    const o = el("option", text); o.value = value; stars.append(o);
  }
  const comment = el("input");
  comment.maxLength = 300; comment.placeholder = "Comment (optional)";
  comment.setAttribute("aria-label", "Comment");
  f.append(stars, comment, el("button", "Rate", "btn"));
  onSubmit(f, async () => {
    const { error } = await db.from("ratings").insert({ request_id: id, ratee, stars: Number(stars.value), comment: comment.value.trim() });
    say(error ? error.message : "Thanks for rating.", !!error);
    refresh();
  });
  return f;
}

async function loadBlocked() {
  const rows = blocked.map((id, i) => {
    const p = el("p", names[id] || `Blocked person ${i + 1}`);
    p.append(" ", button("Unblock", async () => {
      const { error } = await db.from("blocks").delete().eq("blocked", id);
      if (error) return say(error.message, true);
      refresh();
    }, "link"));
    return p;
  });
  $("blocked").replaceChildren(...(rows.length ? rows : [el("p", "Nobody.", "soft")]));
}

async function removeAccount() {
  if (prompt("This can't be undone. Type DELETE to confirm.") !== "DELETE") return;
  if (profile.sample_path) await db.storage.from("samples").remove([profile.sample_path]);
  const { error } = await db.rpc("delete_me");
  if (error) return say(error.message, true);
  await db.auth.signOut({ scope: "local" });
  location.href = "index.html";
}
