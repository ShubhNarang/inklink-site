// Signed-in visitors get the app's tabs instead of "Sign in".
// Reads the session Supabase saved in this browser, so no library is needed here.
(() => {
  if (!globalThis.localStorage?.getItem("sb-tpjebwwmfqkxhwzabfpk-auth-token")) return;
  const nav = document.getElementById("nav");
  nav.className = "signed";
  nav.replaceChildren(...["Requests", "Writers", "Account"].map(name => {
    const a = document.createElement("a");
    a.href = "app.html#" + name.toLowerCase();
    a.textContent = name;
    return a;
  }));
  const need = document.getElementById("need");   // the home page's "I need writing"
  if (need) {
    need.href = "app.html";
    need.textContent = "New request";
  }
})();
