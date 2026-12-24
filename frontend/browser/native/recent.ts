"use client";
/** "Recent albums" history: Capacitor Preferences in the app, localStorage on the web. */
export interface RecentAlbum {
  id: string;
  title: string;
  studio: string;
  color: string;
  logo: string | null;
  at: number;
}

const KEY = "arl.recent-albums";

async function prefs() {
  const { Capacitor } = await import("@capacitor/core");
  if (!Capacitor.isNativePlatform()) return null;
  return (await import("@capacitor/preferences")).Preferences;
}

export async function getRecentAlbums(): Promise<RecentAlbum[]> {
  try {
    const p = await prefs();
    const raw = p ? (await p.get({ key: KEY })).value : localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as RecentAlbum[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function addRecentAlbum(a: Omit<RecentAlbum, "at">): Promise<void> {
  const list = (await getRecentAlbums()).filter((x) => x.id !== a.id);
  list.unshift({ ...a, at: Date.now() });
  const raw = JSON.stringify(list.slice(0, 12));
  try {
    const p = await prefs();
    if (p) await p.set({ key: KEY, value: raw });
    else localStorage.setItem(KEY, raw);
  } catch {
    /* storage full or blocked → history is optional */
  }
}
