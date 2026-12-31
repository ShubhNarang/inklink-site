// Shared by writer.html and customer.html. <body data-role="writer|customer"> picks the role.
const role = document.body.dataset.role;
const form = $("profile");

(async () => {
  $("google").onclick = signIn;
  const user = await currentUser();
  $("signin").hidden = !!user;
  form.hidden = !user;
  if (!user) return googleReady();

  const [{ data: profile }, { data: contact }] = await Promise.all([
    db.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    db.from("private_contacts").select("phone").eq("user_id", user.id).maybeSingle()
  ]);
  if (profile) {
    for (const field of form.elements) {
      if (!(field.name in profile)) continue;
      if (field.type === "checkbox") field.checked = profile[field.name];
      else field.value = profile[field.name] ?? "";
    }
  } else {
    form.elements.name.value = user.user_metadata.full_name || "";
    if (role === "customer") {   // first visit: just the details, with writing as an extra
      $("fresh").hidden = $("towrite").hidden = false;
      $("who").textContent = user.email;
      $("other").onclick = signOut;
      form.className = "card";
    }
  }
  if (contact) form.elements.phone.value = contact.phone;
  if (profile?.sample_path && $("have")) $("have").hidden = false;

  let next = "app.html";
  $("save").onclick = () => { next = "app.html"; };
  if (role === "customer") $("towrite").onclick = () => { next = "writer.html"; };

  onSubmit(form, async () => {
    const input = form.elements;
    const row = {
      name: input.name.value.trim(), college: input.college.value,
      course: input.course.value, semester: Number(input.semester.value)
    };
    row["is_" + role] = true;
    if (role === "writer") {
      row.pages_per_week = Number(input.pages_per_week.value);
      row.diagrams = input.diagrams.checked;
      row.ready_in = Number(input.ready_in.value);
      row.urgent = row.ready_in < 2;
    }
    say("Saving…");
    const file = input.sample?.files[0];
    if (role === "writer" && !file && !profile?.sample_path) return say("Add a photo of your handwriting.", true);
    if (file) {
      if (file.size > 5 * 1024 * 1024) return say("The photo must be under 5 MB.", true);
      row.sample_path = `${user.id}/${Date.now()}.${file.type.split("/")[1]}`;
      const up = await db.storage.from("samples").upload(row.sample_path, file);
      if (up.error) return say(up.error.message, true);
    }
    const saved = profile
      ? await db.from("profiles").update(row).eq("id", user.id)
      : await db.from("profiles").insert({ id: user.id, ...row });
    if (saved.error) return say(saved.error.message, true);
    const phone = await db.from("private_contacts").upsert({ user_id: user.id, phone: input.phone.value });
    if (phone.error) return say(phone.error.message, true);
    if (file && profile?.sample_path) await db.storage.from("samples").remove([profile.sample_path]);
    location.href = next;
  });
})();
