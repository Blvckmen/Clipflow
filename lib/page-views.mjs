// Which dashboard pages get opened, counted per workspace, page and UTC day (page_views), so changes to the app can
// follow real use. Only these names are counted: a page, its Settings tab or Queue view, the editor, the phone review
// feed and the clip player. Nothing about what's on the page is kept. Each tab counts a page once a day (firstVisit).
export const PAGES = Object.freeze(["Overview", "Streamers", "Recordings", "Clip library", "Publishing", "Connections", "Analytics", "Settings"]);
export const SETTINGS_TABS = Object.freeze(["clips", "look", "moments", "posting", "recordings", "pc", "team", "plan", "account"]);
export const QUEUE_VIEWS = Object.freeze(["list", "week"]);
export const OVERLAYS = Object.freeze(["Editor", "Review feed", "Clip player"]);

/** The name a page view is counted under, or null if it isn't one of the known pages. */
export function pageName(value) {
  if (typeof value !== "string" || value.length > 40) return null;
  if (OVERLAYS.includes(value) || PAGES.includes(value)) return value === "Settings" || value === "Publishing" ? null : value;
  const [page, part, extra] = value.split("/");
  if (extra !== undefined) return null;
  if (page === "Settings" && SETTINGS_TABS.includes(part)) return value;
  if (page === "Publishing" && QUEUE_VIEWS.includes(part)) return value;
  return null;
}

/** The UTC day a view at `now` is counted on, as YYYY-MM-DD. */
export const viewDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

// Each browser tab counts a page at most once a UTC day, so a busy session costs one database write per page, not one
// per click. Kept in sessionStorage, which ends with the tab: a count is roughly "sessions that opened this page".
const SEEN_KEY = "clipflow.pageViews";
/** Whether `page` still has to be counted from this tab today; remembers it in `store` (sessionStorage) when so. */
export function firstVisit(store, page, now = Date.now()) {
  const day = viewDay(now);
  let seen = null;
  try { seen = JSON.parse(store.getItem(SEEN_KEY) ?? "null"); } catch { seen = null; }
  if (!seen || seen.day !== day || !Array.isArray(seen.pages)) seen = { day, pages: [] };
  if (seen.pages.includes(page)) return false;
  seen.pages.push(page);
  try { store.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* storage full or blocked: counted again next time */ }
  return true;
}
