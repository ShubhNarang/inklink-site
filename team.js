// The owner's page: who is an admin. The database checks every call (database/owner.sql).
const add = $("add");

(async () => {
  $("google").onclick = signIn;
  const user = await currentUser();
  $("signin").hidden = !!user;
  if (!user) return googleReady();
  const { data } = await db.rpc("is_owner");
  if (data !== true) return say("Only the InkLink owner can manage admins.", true);
  $("team").hidden = false;
  onSubmit(add, async () => {
    const { error } = await db.rpc("admin_add", { address: add.elements.email.value.trim() });
    if (error) return say(error.message, true);
    add.elements.email.value = "";
    say("Admin added.");
    await load();
  });
  load();
})();

async function load() {
  const { data, error } = await db.rpc("admin_list");
  if (error) return say(error.message, true);
  $("admins").replaceChildren(...data.map(row));
}

function row(a) {
  const box = el("div", undefined, "item");
  box.append(el("h3", a.name || a.email), el("p", a.email, "small soft"));
  if (a.owner) box.append(el("p", "Owner", "status accepted"));
  else {
    const remove = el("button", "Remove admin", "link danger");
    remove.type = "button";
    remove.onclick = async () => {
      if (!confirm(`Remove ${a.email} as an admin?`)) return;
      const { error } = await db.rpc("admin_remove", { uid: a.id });
      say(error ? error.message : "Removed.", !!error);
      await load();
    };
    box.append(remove);
  }
  return box;
}
