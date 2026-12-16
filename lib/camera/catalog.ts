/**
 * Cameras a studio can connect to a live event, and the plain-language steps for each.
 *
 *   direct_ftp    the camera has FTP upload built in (or through its own transmitter): it sends
 *                 photos over Wi-Fi by itself, nothing else needed.
 *   phone_bridge  any other camera: photos reach a phone or laptop (the camera maker's app, an SD card
 *                 reader or a USB import) and the sync page sends them on. Works with every camera.
 *
 * A model is listed as direct_ftp only when FTP upload is a documented feature of that body. If in
 * doubt it is listed as phone_bridge (which always works); "Other camera with FTP" covers the rest.
 * Menu names differ slightly between models and firmware versions, so steps name the menu path
 * and the setting, and the guide says so.
 *
 * Placeholders filled in per camera: {host} {port} {user} {password} {code} {secure}
 */

export type CameraBrand = "Sony" | "Canon" | "Nikon" | "Fujifilm" | "Panasonic" | "Other";
export type SyncMode = "direct_ftp" | "phone_bridge";

export const BRANDS: CameraBrand[] = ["Sony", "Canon", "Nikon", "Fujifilm", "Panasonic", "Other"];

export interface SetupStep {
  title: string;
  /** Plain text; **bold** marks menu names and values to set. */
  body: string;
}

export interface CameraFamily {
  id: string;
  mode: SyncMode;
  steps: SetupStep[];
  /** Short tips shown under the steps. */
  tips: string[];
}

export interface CameraModel {
  /** Stable id (saved with a studio's cameras). */
  id: string;
  brand: CameraBrand;
  model: string;
  family: string;
  /** Extra requirement for this body, e.g. a wireless transmitter. */
  note?: string;
  /** Other names people search for. */
  aliases?: string[];
}

const JPEG_TIP = "Shoot **JPEG** (or RAW + JPEG). HEIF / HIF files are skipped by the gallery.";
const HOTSPOT_TIP = "A 5 GHz phone hotspot or pocket router near the stage works best. Keep the camera within a few metres of it.";
const SPEED_TIP =
  "Fastest delivery: if your camera can send a smaller copy (JPEG size **M** or **S**, or **resize for transfer**), choose it. Photos reach guests in a few seconds even on a phone hotspot, and the full-size original stays on your card.";
const BACKUP_TIP = "Your memory card keeps every original. Sending to the gallery never deletes anything from the camera.";

const ftpServerLines = "Server / host **{host}**, port **{port}**, user **{user}**, password **{password}**, folder **/** (root). Secure / FTPS: **{secure}**.";

export const FAMILIES: Record<string, CameraFamily> = {
  sony_ftp: {
    id: "sony_ftp",
    mode: "direct_ftp",
    steps: [
      {
        title: "Join the Wi-Fi",
        body: "Press **MENU → Network → Wi-Fi → Access Point Set.** and connect to your phone hotspot or pocket router.",
      },
      {
        title: "Enter the server",
        body: `Go to **MENU → Network → FTP Transfer Func. → Server Setting → Server 1** (on newer bodies it sits under **Transfer/Remote**). ${ftpServerLines} If you see **Passive Mode**, set it **On**.`,
      },
      {
        title: "Send JPEGs only",
        body: "Shoot **JPEG** or **RAW + JPEG**. If your body has **RAW+J/H Transfer Target**, choose **JPEG** so RAW files stay on the card.",
      },
      {
        title: "Turn it on",
        body: "Set **FTP Function: On** and **Auto FTP Transfer: On**. Every new shot now uploads by itself. To send only picks, leave auto off and use **FTP Transfer** in playback.",
      },
    ],
    tips: [JPEG_TIP, SPEED_TIP, HOTSPOT_TIP, BACKUP_TIP],
  },
  canon_ftp: {
    id: "canon_ftp",
    mode: "direct_ftp",
    steps: [
      {
        title: "Start the FTP set-up",
        body: "Press **MENU → Network → Network settings: Enable → Connection settings**, pick an empty **SET**, then **Set up with wizard → FTP transfer**.",
      },
      {
        title: "Join Wi-Fi and enter the server",
        body: `Choose **Wireless LAN**, connect to your hotspot, then fill in the FTP server: ${ftpServerLines} Set **Passive mode: Enable**, **Proxy server: Do not use**, target folder **Root folder**.`,
      },
      {
        title: "Send JPEGs only",
        body: "Shoot **JPEG** or **RAW + JPEG**. In **FTP transfer settings → Type/size to transfer**, choose **JPEG only**. In the setup menu set **Auto power off: Disable** so the connection stays up.",
      },
      {
        title: "Turn on auto transfer",
        body: "In **FTP transfer settings** set **Automatic transfer: Enable**. To send only picks, use **Transfer with SET** in playback instead.",
      },
    ],
    tips: [JPEG_TIP, SPEED_TIP, HOTSPOT_TIP, BACKUP_TIP],
  },
  nikon_ftp: {
    id: "nikon_ftp",
    mode: "direct_ftp",
    steps: [
      {
        title: "Create a network profile",
        body: "Press **MENU → Network menu → Connect to FTP server → Network settings → Create profile** and connect to your hotspot (**Search for Wi-Fi network**).",
      },
      {
        title: "Enter the server",
        body: `In the profile's FTP server settings choose server type **FTP**${"{secureNikon}"} and enter: ${ftpServerLines} Set **PASV mode: ON**.`,
      },
      {
        title: "Send JPEGs only",
        body: "Shoot **JPEG** or **RAW + JPEG**. Under **Options → Upload RAW + JPEG as**, choose **JPEG only**.",
      },
      {
        title: "Turn on auto upload",
        body: "Under **Options** set **Auto upload: ON**, then **Connect to FTP server → Enable**. The FTP icon turns green when photos are flowing.",
      },
    ],
    tips: [JPEG_TIP, SPEED_TIP, HOTSPOT_TIP, BACKUP_TIP],
  },
  fuji_ftp: {
    id: "fuji_ftp",
    mode: "direct_ftp",
    steps: [
      {
        title: "Open the FTP settings",
        body: "Press **MENU → NETWORK/USB SETTING** and open the FTP connection setting (**CREATE/EDIT CONNECTION SETTING**).",
      },
      {
        title: "Join Wi-Fi and enter the server",
        body: `Connect to your hotspot, then fill in the FTP server: ${ftpServerLines} Set **PASSIVE MODE: ON**.`,
      },
      {
        title: "Send JPEGs only",
        body: "Shoot **JPEG** or **RAW + JPEG** (not HEIF), and set the files to transfer to **JPEG**.",
      },
      {
        title: "Turn on auto transfer",
        body: "Turn on **auto FTP transfer** so every new shot uploads by itself.",
      },
    ],
    tips: [JPEG_TIP, SPEED_TIP, HOTSPOT_TIP, BACKUP_TIP],
  },
  generic_ftp: {
    id: "generic_ftp",
    mode: "direct_ftp",
    steps: [
      {
        title: "Find the FTP menu",
        body: "Look in the camera's **Network** or **Wireless** menu for **FTP** (some cameras call it FTP transfer or FTP upload).",
      },
      {
        title: "Join Wi-Fi and enter the server",
        body: `Connect to your hotspot, then fill in: ${ftpServerLines} Turn **Passive (PASV) mode on**.`,
      },
      {
        title: "Send JPEGs only",
        body: "Shoot **JPEG** or **RAW + JPEG** and send only the JPEG.",
      },
      {
        title: "Turn on auto upload",
        body: "Turn on automatic upload. If your menu has no FTP at all, use the phone bridge instead (no FTP needed).",
      },
    ],
    tips: [JPEG_TIP, SPEED_TIP, HOTSPOT_TIP],
  },
  phone_bridge: {
    id: "phone_bridge",
    mode: "phone_bridge",
    steps: [
      {
        title: "Open the sync page on a phone",
        body: "On the assistant's phone (or a laptop), scan the **Sync QR**. It opens the sync page already connected to this event. No QR? Open **/camera** and enter code **{code}** and password **{password}**.",
      },
      {
        title: "Get the photos onto the phone",
        body: "Pick whichever suits you: the camera maker's app (**{app}**) with auto transfer on, an **SD card reader** plugged into the phone, or on iPhone a **USB-C cable** from the camera and **Photos → Import**.",
      },
      {
        title: "Send them",
        body: "On the sync page tap **Send from gallery** and choose the new photos. Photos already sent are skipped automatically, so you can safely pick a whole batch again.",
      },
      {
        title: "Repeat during the event",
        body: "Every few minutes, send the latest picks. They appear in the guest gallery and in Find my photos within seconds.",
      },
    ],
    tips: ["Keep the sync page open on the phone: it stays connected for 48 hours after the last photo.", JPEG_TIP, BACKUP_TIP],
  },
};

/** The camera maker's own app, used to move photos to the phone (phone bridge). */
export const BRAND_APP: Record<CameraBrand, string> = {
  Sony: "Sony Creators' App",
  Canon: "Canon Camera Connect",
  Nikon: "Nikon SnapBridge",
  Fujifilm: "FUJIFILM XApp",
  Panasonic: "LUMIX Sync / LUMIX Lab",
  Other: "your camera's app",
};

const m = (id: string, brand: CameraBrand, model: string, family: string, extra: Partial<CameraModel> = {}): CameraModel => ({ id, brand, model, family, ...extra });

export const CAMERAS: CameraModel[] = [
  // Sony: FTP transfer built in
  m("sony-a1", "Sony", "Sony α1", "sony_ftp", { aliases: ["a1", "ilce-1"] }),
  m("sony-a1-ii", "Sony", "Sony α1 II", "sony_ftp", { aliases: ["a1 ii", "a1 mark 2", "ilce-1m2"] }),
  m("sony-a9", "Sony", "Sony α9", "sony_ftp", { aliases: ["a9", "ilce-9"] }),
  m("sony-a9-ii", "Sony", "Sony α9 II", "sony_ftp", { aliases: ["a9 ii", "a9 mark 2", "ilce-9m2"] }),
  m("sony-a9-iii", "Sony", "Sony α9 III", "sony_ftp", { aliases: ["a9 iii", "a9 mark 3", "ilce-9m3"] }),
  m("sony-a7r-iv", "Sony", "Sony α7R IV / IVA", "sony_ftp", { aliases: ["a7r iv", "a7r4", "a7riv", "ilce-7rm4"] }),
  m("sony-a7r-v", "Sony", "Sony α7R V", "sony_ftp", { aliases: ["a7r v", "a7r5", "ilce-7rm5"] }),
  m("sony-a7-iv", "Sony", "Sony α7 IV", "sony_ftp", { aliases: ["a7 iv", "a7iv", "a74", "a7 mark 4", "ilce-7m4"] }),
  m("sony-a7s-iii", "Sony", "Sony α7S III", "sony_ftp", { aliases: ["a7s iii", "a7s3", "ilce-7sm3"] }),
  m("sony-a7c-ii", "Sony", "Sony α7C II", "sony_ftp", { aliases: ["a7c ii", "a7c2", "ilce-7cm2"] }),
  m("sony-a7cr", "Sony", "Sony α7CR", "sony_ftp", { aliases: ["a7cr", "ilce-7cr"] }),
  // Sony: phone bridge
  m("sony-a7-iii", "Sony", "Sony α7 III / α7R III", "phone_bridge", { aliases: ["a7 iii", "a7iii", "a73", "a7r iii", "a7r3"] }),
  m("sony-a7-ii", "Sony", "Sony α7 II / α7R II / α7S II", "phone_bridge", { aliases: ["a7 ii", "a7ii", "a72"] }),
  m("sony-a6700", "Sony", "Sony α6700 / α6600 / α6400", "phone_bridge", { aliases: ["a6700", "a6600", "a6400", "a6100"] }),
  m("sony-zv", "Sony", "Sony ZV-E10 / ZV-E1", "phone_bridge", { aliases: ["zv-e10", "zve10", "zv-e1"] }),
  m("sony-a7c", "Sony", "Sony α7C", "phone_bridge", { aliases: ["a7c"] }),

  // Canon: FTP transfer built in
  m("canon-r1", "Canon", "Canon EOS R1", "canon_ftp", { aliases: ["r1"] }),
  m("canon-r3", "Canon", "Canon EOS R3", "canon_ftp", { aliases: ["r3"] }),
  m("canon-r5", "Canon", "Canon EOS R5", "canon_ftp", { aliases: ["r5"] }),
  m("canon-r5-ii", "Canon", "Canon EOS R5 Mark II", "canon_ftp", { aliases: ["r5 ii", "r5 mark 2", "r5m2", "r5ii"] }),
  m("canon-r6-ii", "Canon", "Canon EOS R6 Mark II", "canon_ftp", { aliases: ["r6 ii", "r6 mark 2", "r6m2", "r6ii"] }),
  m("canon-1dx-iii", "Canon", "Canon EOS-1D X Mark III", "canon_ftp", { note: "Wi-Fi FTP needs the WFT-E9 transmitter (or use the built-in LAN port).", aliases: ["1dx iii", "1dx mark 3", "1dx3"] }),
  m("canon-5d-iv-wft", "Canon", "Canon EOS 5D Mark IV + WFT-E7", "canon_ftp", { note: "FTP needs the WFT-E7 transmitter. Without it, choose the 5D Mark IV phone bridge entry.", aliases: ["5d iv", "5d4", "5d mark 4", "wft-e7"] }),
  // Canon: phone bridge
  m("canon-r6", "Canon", "Canon EOS R6", "phone_bridge", { aliases: ["r6"] }),
  m("canon-r8", "Canon", "Canon EOS R8 / RP", "phone_bridge", { aliases: ["r8", "rp"] }),
  m("canon-r", "Canon", "Canon EOS R", "phone_bridge", { aliases: ["eos r"] }),
  m("canon-r7", "Canon", "Canon EOS R7 / R10 / R50", "phone_bridge", { aliases: ["r7", "r10", "r50"] }),
  m("canon-5d-iv", "Canon", "Canon EOS 5D Mark IV (no transmitter)", "phone_bridge", { aliases: ["5d iv", "5d4", "5d mark 4"] }),
  m("canon-5d-iii", "Canon", "Canon EOS 5D Mark III / 6D / 6D Mark II", "phone_bridge", { aliases: ["5d iii", "5d3", "6d", "6d ii"] }),

  // Nikon: FTP built in, or through a transmitter
  m("nikon-z9", "Nikon", "Nikon Z9", "nikon_ftp", { aliases: ["z9"] }),
  m("nikon-z8", "Nikon", "Nikon Z8", "nikon_ftp", { aliases: ["z8"] }),
  m("nikon-z6-iii", "Nikon", "Nikon Z6III", "nikon_ftp", { aliases: ["z6 iii", "z6iii", "z63", "z6 3"] }),
  m("nikon-d6", "Nikon", "Nikon D6", "nikon_ftp", { note: "Wi-Fi FTP needs the WT-6 transmitter (or use the built-in LAN port).", aliases: ["d6"] }),
  m("nikon-d5", "Nikon", "Nikon D5", "nikon_ftp", { note: "Wi-Fi FTP needs the WT-6 transmitter (or use the built-in LAN port).", aliases: ["d5"] }),
  m("nikon-d850-wt7", "Nikon", "Nikon D850 + WT-7", "nikon_ftp", { note: "FTP needs the WT-7 transmitter; its menus are under Network → Wired LAN/WT.", aliases: ["d850", "wt-7"] }),
  // Nikon: phone bridge
  m("nikon-zf", "Nikon", "Nikon Zf / Zfc", "phone_bridge", { aliases: ["zf", "zfc"] }),
  m("nikon-z6-ii", "Nikon", "Nikon Z6II / Z7II", "phone_bridge", { aliases: ["z6 ii", "z6ii", "z7 ii", "z7ii"] }),
  m("nikon-z5", "Nikon", "Nikon Z5 / Z5II", "phone_bridge", { aliases: ["z5", "z5 ii", "z5ii"] }),
  m("nikon-z50", "Nikon", "Nikon Z50 / Z50II / Z30", "phone_bridge", { aliases: ["z50", "z30"] }),
  m("nikon-d750", "Nikon", "Nikon D750 / D780 / D850 (no transmitter)", "phone_bridge", { aliases: ["d750", "d780", "d850"] }),

  // Fujifilm
  m("fuji-x-h2s", "Fujifilm", "Fujifilm X-H2S", "fuji_ftp", { note: "Use the FT-XH grip, or built-in Wi-Fi FTP on current firmware.", aliases: ["x-h2s", "xh2s"] }),
  m("fuji-x-h2", "Fujifilm", "Fujifilm X-H2", "fuji_ftp", { note: "Use the FT-XH grip, or built-in Wi-Fi FTP on current firmware.", aliases: ["x-h2", "xh2"] }),
  m("fuji-gfx100-ii", "Fujifilm", "Fujifilm GFX100 II", "fuji_ftp", { aliases: ["gfx100 ii", "gfx 100 ii", "gfx100ii"] }),
  m("fuji-x-t5", "Fujifilm", "Fujifilm X-T5 / X-T4", "phone_bridge", { aliases: ["x-t5", "xt5", "x-t4", "xt4"] }),
  m("fuji-x-s20", "Fujifilm", "Fujifilm X-S20 / X-S10", "phone_bridge", { aliases: ["x-s20", "xs20", "x-s10"] }),
  m("fuji-x100", "Fujifilm", "Fujifilm X100VI / X100V", "phone_bridge", { aliases: ["x100vi", "x100v", "x100"] }),

  // Panasonic
  m("pana-s5-ii", "Panasonic", "Panasonic LUMIX S5II / S5IIX", "phone_bridge", { aliases: ["s5 ii", "s5ii", "s5iix", "s5 iix"] }),
  m("pana-s1", "Panasonic", "Panasonic LUMIX S1 / S1R / S1H", "phone_bridge", { aliases: ["s1", "s1r", "s1h"] }),
  m("pana-gh", "Panasonic", "Panasonic LUMIX GH6 / GH7 / G9II", "phone_bridge", { aliases: ["gh6", "gh7", "g9 ii", "g9ii"] }),

  // Anything else
  m("other-ftp", "Other", "Other camera with FTP", "generic_ftp", { aliases: ["ftp", "wireless transmitter", "leica", "hasselblad", "olympus", "om system", "ricoh", "pentax"] }),
  m("other-any", "Other", "Any other camera", "phone_bridge", { aliases: ["dslr", "mirrorless", "point and shoot", "leica", "olympus", "om system", "ricoh", "pentax", "gopro"] }),
];

export function cameraById(id: string | null | undefined): CameraModel | null {
  return CAMERAS.find((c) => c.id === id) ?? null;
}

export function familyOf(c: CameraModel): CameraFamily {
  return FAMILIES[c.family]!;
}

export function modeOf(c: CameraModel): SyncMode {
  return familyOf(c).mode;
}

const norm = (s: string) => s.toLowerCase().replace(/α/g, "a").replace(/[\s\-_/·.]+/g, "");

/** Search by model, brand or alias; ignores spaces, dashes and "α"/"a" (so "a7iv", "A7 IV", "α7 IV" all match). */
export function searchCameras(query: string, brand: CameraBrand | "All" | "bridge" = "All"): CameraModel[] {
  const qn = norm(query.trim());
  return CAMERAS.filter((c) => {
    if (brand === "bridge" ? modeOf(c) !== "phone_bridge" : brand !== "All" && c.brand !== brand) return false;
    if (!qn) return true;
    return [c.model, c.brand, ...(c.aliases ?? [])].some((s) => norm(s).includes(qn));
  });
}

export interface StepValues {
  host: string;
  port: number;
  user: string;
  password: string;
  code: string;
  secure: boolean;
  brand: CameraBrand;
}

/** Fills the placeholders of one camera's steps with its real connection details. */
export function fillStep(text: string, v: StepValues): string {
  return text
    .replaceAll("{host}", v.host)
    .replaceAll("{port}", String(v.port))
    .replaceAll("{user}", v.user || "—")
    .replaceAll("{password}", v.password)
    .replaceAll("{code}", `${v.code.slice(0, 3)}-${v.code.slice(3)}`)
    .replaceAll("{secure}", v.secure ? "On (FTPS)" : "Off")
    .replaceAll("{secureNikon}", v.secure ? " (or **FTPS**)" : "")
    .replaceAll("{app}", BRAND_APP[v.brand]);
}
