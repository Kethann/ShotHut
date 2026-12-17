/**
 * A made-up celebration for the home page's live demo. Every call is a new one: the people, the occasion, the city,
 * the time, the photos themselves (painted, not real), which of them the guest is in, and how many photos the
 * gallery already holds. Used on the server for the first view and in the browser for every loop after it.
 */
export type DemoPhoto = { id: string; t: string; paint: string; you: boolean; arrive: number };
export type DemoEvening = { title: string; event: string; total: number; photos: DemoPhoto[]; selfie: string };

const HER = ["Ananya", "Meera", "Isha", "Diya", "Zoya", "Riya", "Sana", "Kavya", "Tara", "Nisha", "Aditi", "Pooja", "Simran", "Aisha", "Naina", "Ira", "Myra", "Saanvi", "Anika", "Gauri", "Amandeep", "Harleen", "Fatima", "Sneha", "Lavanya", "Divya"];
const HIM = ["Rohan", "Arjun", "Kabir", "Vihaan", "Aarav", "Aditya", "Dev", "Nikhil", "Samar", "Rahul", "Karan", "Ishaan", "Reyansh", "Vivaan", "Siddharth", "Manav", "Yash", "Arnav", "Rehan", "Samanpreet", "Harjot", "Imran", "Varun", "Pranav", "Akash", "Neel"];
const KID = ["Aarav", "Myra", "Kiaan", "Anaya", "Vivaan", "Inaya", "Advik", "Kiara"];
const COUPLE_EVENTS = ["Sangeet night", "Haldi morning", "Mehendi evening", "Wedding reception", "Engagement", "Cocktail night", "Pheras at dawn", "Anand Karaj", "Nikah", "Wedding lunch", "Roka ceremony", "Anniversary dinner"];
const CITIES = ["Udaipur", "Jaipur", "Goa", "Mumbai", "Bengaluru", "Delhi", "Rishikesh", "Kochi", "Hyderabad", "Kolkata", "Chandigarh", "Amritsar", "Pune", "Lucknow", "Mysuru", "Jodhpur", "Chennai", "Ahmedabad", "Shimla", "Coorg"];

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const between = (a: number, b: number) => a + Math.random() * (b - a);
const shuffle = <T,>(list: readonly T[]): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};
const clock = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24, m = Math.round(minutes % 60);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

/** A painted "photo": warm light on velvet, in one of a few kinds of moment, never twice the same. */
function paint(): string {
  const base = pick([["#2e0d3d", "#0f0516"], ["#3a1050", "#130618"], ["#45175c", "#140619"], ["#4c1a66", "#1a0722"], ["#5a1430", "#18060d"], ["#241e5e", "#0b0919"]]);
  const warm = () => pick(["#ffd9a0", "#fff1c9", "#ffd28a", "#f7b267", "#f4cf9a", "#ffe7b8", "#e9b98a"]);
  const angle = Math.round(between(140, 220));
  const kind = Math.floor(Math.random() * 4);
  const layers: string[] = [];
  if (kind === 0) {
    // a face in soft light
    layers.push(`radial-gradient(${between(42, 58).toFixed(0)}% ${between(34, 46).toFixed(0)}% at ${between(30, 70).toFixed(0)}% ${between(26, 44).toFixed(0)}%, ${warm()} 0%, #8b4a86 ${between(35, 48).toFixed(0)}%, transparent 74%)`);
  } else if (kind === 1) {
    // fairy lights
    for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
      const r = between(6, 13).toFixed(0);
      layers.push(`radial-gradient(${r}% ${(+r * 0.8).toFixed(0)}% at ${between(15, 85).toFixed(0)}% ${between(15, 70).toFixed(0)}%, ${warm()} 0%, transparent 100%)`);
    }
    layers.push(`radial-gradient(60% 50% at 50% 85%, #6b2a8f 0%, transparent 75%)`);
  } else if (kind === 2) {
    // the stage: a glow below, a figure above
    layers.push(`radial-gradient(70% 50% at 50% 100%, #c8952f 0%, transparent 70%)`, `radial-gradient(38% 28% at ${between(30, 70).toFixed(0)}% 24%, ${warm()} 0%, transparent 70%)`);
  } else {
    // two people close together
    const x = between(32, 46);
    layers.push(`radial-gradient(26% 21% at ${x.toFixed(0)}% 36%, ${warm()} 0%, transparent 100%)`, `radial-gradient(24% 19% at ${(x + between(20, 28)).toFixed(0)}% 40%, ${warm()} 0%, transparent 100%)`, `radial-gradient(80% 55% at 50% 100%, #5a1d78 0%, transparent 72%)`);
  }
  layers.push(`linear-gradient(${angle}deg, ${base[0]}, ${base[1]})`);
  return layers.join(", ");
}

export function newEvening(): DemoEvening {
  const kind = Math.random();
  const city = pick(CITIES);
  let title: string, event: string;
  if (kind < 0.82) {
    title = `${pick(HER)} & ${pick(HIM)}`;
    event = `${pick(COUPLE_EVENTS)}, ${city}`;
  } else if (kind < 0.92) {
    const k = pick(KID);
    title = `${k}'s first birthday`;
    event = `Birthday party, ${city}`;
  } else {
    title = `${pick(HER)} turns ${Math.round(between(18, 30))}`;
    event = `Birthday dinner, ${city}`;
  }
  const count = 6;
  const yours = new Set(shuffle([...Array(count).keys()]).slice(0, 2 + Math.floor(Math.random() * 3)));
  const order = shuffle([...Array(count).keys()]); // the order the photos come in, not left to right
  let minutes = between(16.5, 21) * 60;
  const photos = Array.from({ length: count }, (_, i) => {
    minutes += between(1, 9);
    return { id: `${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`, t: clock(minutes), paint: paint(), you: yours.has(i), arrive: order.indexOf(i) };
  });
  const skin = pick(["#f3cfa6", "#e8b98c", "#d9a274", "#c58a5c", "#f5d7b8"]);
  const hair = pick(["#2a1410", "#1b0f0c", "#3b2316", "#120a08"]);
  const selfie = `radial-gradient(34% 30% at 50% 42%, ${skin} 0 98%, transparent), radial-gradient(46% 34% at 50% 26%, ${hair} 0 98%, transparent), radial-gradient(70% 46% at 50% 100%, ${pick(["#8b4a86", "#b23a68", "#4f43c9", "#c8952f"])} 0 98%, transparent), linear-gradient(160deg, #3d1652, #1b0a24)`;
  return { title, event, total: Math.round(between(60, 640)), photos, selfie };
}
