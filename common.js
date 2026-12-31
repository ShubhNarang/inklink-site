// Publishable key: safe in the browser. Access is limited by the rules in database/app.sql.
const db = supabase.createClient(
  "https://tpjebwwmfqkxhwzabfpk.supabase.co",
  "sb_publishable_h0AoOHD4HvXwBVUPpLHvGw_z0WLI45A"
);

const $ = id => document.getElementById(id);

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;   // never innerHTML: users write this text
  if (cls) node.className = cls;
  return node;
}

function say(text, isError) {
  const box = $("status");
  box.textContent = text;
  box.className = isError ? "error" : "";
}

// Runs a form's submit handler, ignoring more clicks until it finishes.
function onSubmit(form, action) {
  let busy = false;
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    try { await action(); } finally { busy = false; }
  };
}

async function currentUser() {
  const { data } = await db.auth.getSession();
  return data.session ? data.session.user : null;
}

// The Google button stays off until Google sign-in is switched on in Supabase.
async function googleReady() {
  const button = $("google");
  button.disabled = true;
  try {
    const res = await fetch(db.supabaseUrl + "/auth/v1/settings", { headers: { apikey: db.supabaseKey } });
    button.disabled = !(await res.json()).external.google;
    if (button.disabled) say("Google sign-in opens soon.");
  } catch { say("Can't connect. Check your internet and reload.", true); }
}

async function signIn() {
  const { error } = await db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.href.split(/[?#]/)[0] }
  });
  if (error) say(error.message, true);
}

async function signOut() {
  await db.auth.signOut();
  location.href = "index.html";
}

// One writer to tick, used on the home page and the requests page.
function writerChoice(id, name, detail) {
  const label = el("label", undefined, "writer"), radio = el("input"), words = el("span");
  Object.assign(radio, { type: "radio", value: id });
  radio.setAttribute("name", "writer");
  words.append(el("b", name), el("small", detail));
  label.append(radio, words);
  return label;
}
