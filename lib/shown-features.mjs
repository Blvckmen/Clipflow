// Features that are built and working but hidden from the dashboard, because no one had used them (live database,
// 2026-12-04: no team members, invites or reactions; no clip translations; no saved text looks; no !clip marks).
// Their code, APIs and stored data stay, so setting one to true brings it straight back.
//  team: Settings → Team, the library's "Team favourites" order and the editor's team reactions.
//  translations: an account's post language (Accounts → account settings). Still shown for an account already set to one.
//  savedLooks: the editor's saved text looks (Text → More).
//  clipCommand: the !clip chat command setting (Settings → Finding moments). The command keeps its current setting.
export const SHOWN = Object.freeze({ team: false, translations: false, savedLooks: false, clipCommand: false });
