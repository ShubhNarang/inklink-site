// [normal, diagram] rupees per page, by tier. database/app.sql computes the real price.
const RATES = [[10, 12], [15, 17], [20, 22]];
const TIERS = ["in more than 24 hours", "within 24 hours", "in 2–3 hours"];
const tierFor = due => {
  const hours = (due - Date.now()) / 36e5;
  return hours <= 3 ? 2 : hours <= 24 ? 1 : 0;
};
