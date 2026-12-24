// ShotHut for Windows and macOS: a secure window around the live ShotHut site.
// Accounts, plans, photos and permissions are the website's own; nothing secret is in this app.
// Run in development: npm run desktop:dev (from the repo root). Packaging: platforms/windows, platforms/macos.
const { app, BrowserWindow, Menu, Notification, session, shell, systemPreferences, nativeTheme } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

// ---------- Settings ----------
// app.json is written by prepare.cjs at build time (URL, name, scheme). SHOTHUT_APP_URL overrides it in development.
function loadSettings() {
  const file = path.join(__dirname, "app.json");
  const fromFile = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  const url = (process.env.SHOTHUT_APP_URL || fromFile.url || "http://localhost:3123").replace(/\/+$/, "");
  return { url, name: fromFile.name || "ShotHut", scheme: fromFile.scheme || "shothut", background: fromFile.background || "#120305" };
}
const SETTINGS = loadSettings();
const APP_URL = new URL(SETTINGS.url);
const OFFLINE_PAGE = path.join(__dirname, "offline", "index.html");

/** Pages that stay in the app: the site and its studio subdomains. Everything else opens in the browser. */
function isOurs(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== APP_URL.protocol) return false;
    return u.host === APP_URL.host || (u.port === APP_URL.port && u.hostname.endsWith(`.${APP_URL.hostname}`));
  } catch {
    return false;
  }
}

/** Same rules as shared/qr-links.ts: the QR / share paths a shothut:// link may open. */
const LINK_PATHS = [
  /^\/v\/[0-9a-f-]{36}$/i,
  /^\/gallery\/[a-z0-9-]{3,80}$/,
  /^\/e\/[a-z0-9-]{3,80}$/,
  /^\/s\/[a-z0-9]{8}$/,
  /^\/s\/[a-z0-9-]{3,48}\/e\/[a-z0-9-]{3,80}$/,
  /^\/d\/[0-9a-f-]{36}$/i,
  /^\/scan$/,
];
function deepLinkTarget(raw) {
  if (typeof raw !== "string") return null;
  let u;
  try {
    u = new URL(raw.replace(new RegExp(`^${SETTINGS.scheme}://`, "i"), "https://link.invalid/"));
  } catch {
    return null;
  }
  const p = u.pathname.replace(/\/+$/, "");
  if (!LINK_PATHS.some((re) => re.test(p))) return null;
  return new URL(p, APP_URL).toString();
}

// ---------- Single instance and deep links ----------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_e, argv) => {
    const link = argv.find((a) => a.toLowerCase().startsWith(`${SETTINGS.scheme}://`));
    focusWindow(link ? deepLinkTarget(link) : null);
  });
}
// Windows / Linux register the scheme for this executable; macOS reads it from Info.plist (electron-builder).
if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient(SETTINGS.scheme, process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient(SETTINGS.scheme);
}
let pendingLink = deepLinkTarget(process.argv.find((a) => a.toLowerCase().startsWith(`${SETTINGS.scheme}://`)));
app.on("open-url", (e, url) => {
  e.preventDefault();
  const target = deepLinkTarget(url);
  if (app.isReady()) focusWindow(target);
  else pendingLink = target;
});

// ---------- Window ----------
let win = null;
const stateFile = () => path.join(app.getPath("userData"), "window.json");

function savedBounds() {
  try {
    const b = JSON.parse(fs.readFileSync(stateFile(), "utf8"));
    if (b.width >= 380 && b.height >= 560) return b;
  } catch {
    /* first run */
  }
  return { width: 1280, height: 840 };
}

function createWindow(startUrl) {
  const b = savedBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 380,
    minHeight: 560,
    show: false,
    title: SETTINGS.name,
    backgroundColor: SETTINGS.background,
    icon: path.join(__dirname, "assets", "icon.png"),
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: true,
      additionalArguments: [`--shothut-version=${app.getVersion()}`],
    },
  });
  if (b.maximized) win.maximize();
  win.once("ready-to-show", () => win.show());

  const remember = () => {
    if (!win || win.isMinimized()) return;
    try {
      fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
    } catch {
      /* not critical */
    }
  };
  win.on("close", remember);
  win.on("closed", () => {
    win = null;
  });

  const wc = win.webContents;
  wc.setUserAgent(`${wc.getUserAgent()} ShotHutDesktop/${app.getVersion()}`);

  // Links to other sites open in the browser; our own pages open in this window.
  wc.setWindowOpenHandler(({ url }) => {
    if (isOurs(url)) {
      void wc.loadURL(url);
    } else openExternal(url);
    return { action: "deny" };
  });
  wc.on("will-navigate", (e, url) => {
    if (isOurs(url) || url.startsWith("file:")) return;
    e.preventDefault();
    openExternal(url);
  });

  // No connection or the site is down: the branded offline page, which returns here on "Try again".
  wc.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted, e.g. a download */) return;
    void win.loadFile(OFFLINE_PAGE, { query: { to: isOurs(url) ? url : APP_URL.toString() } });
  });

  wc.on("context-menu", (_e, params) => contextMenu(params).popup({ window: win }));
  void wc.loadURL(startUrl || APP_URL.toString());
}

function focusWindow(target) {
  if (!win) {
    if (app.isReady()) createWindow(target);
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (target) void win.webContents.loadURL(target);
}

function openExternal(url) {
  try {
    const u = new URL(url);
    // Only web, mail and phone links leave the app; never files or custom schemes.
    if (["https:", "http:", "mailto:", "tel:"].includes(u.protocol)) void shell.openExternal(u.toString());
  } catch {
    /* ignore malformed links */
  }
}

// ---------- Context menu ----------
function contextMenu(p) {
  const items = [];
  if (p.linkURL && /^https?:/.test(p.linkURL)) {
    items.push({ label: "Open link in browser", click: () => openExternal(p.linkURL) }, { label: "Copy link", role: "copyLink" });
  }
  if (p.mediaType === "image" && p.srcURL && /^https?:/.test(p.srcURL)) {
    items.push({ label: "Save image", click: () => win?.webContents.downloadURL(p.srcURL) }, { label: "Copy image", click: () => win?.webContents.copyImageAt(p.x, p.y) });
  }
  if (p.isEditable) {
    if (items.length) items.push({ type: "separator" });
    items.push({ role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" });
  } else if (p.selectionText) {
    if (items.length) items.push({ type: "separator" });
    items.push({ role: "copy" });
  }
  if (!items.length) items.push({ label: "Back", enabled: win?.webContents.navigationHistory.canGoBack() ?? false, click: () => win?.webContents.navigationHistory.goBack() }, { role: "reload" });
  return Menu.buildFromTemplate(items);
}

// ---------- App menu ----------
function appMenu() {
  const mac = process.platform === "darwin";
  const go = (p) => () => {
    if (win) void win.webContents.loadURL(new URL(p, APP_URL).toString());
    else createWindow(new URL(p, APP_URL).toString());
  };
  const template = [
    ...(mac ? [{ role: "appMenu" }] : []),
    { label: "File", submenu: [mac ? { role: "close" } : { role: "quit" }] },
    { role: "editMenu" },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools" }]),
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Go",
      submenu: [
        { label: "Back", accelerator: mac ? "Cmd+[" : "Alt+Left", click: () => win?.webContents.navigationHistory.goBack() },
        { label: "Forward", accelerator: mac ? "Cmd+]" : "Alt+Right", click: () => win?.webContents.navigationHistory.goForward() },
        { type: "separator" },
        { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: go("/") },
        { label: "Studio", accelerator: "CmdOrCtrl+Shift+S", click: go("/studio") },
        { label: "Scan an album", click: go("/scan") },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: "Pricing", click: () => openExternal(new URL("/pricing", APP_URL).toString()) },
        { label: "Contact", click: () => openExternal(new URL("/contact", APP_URL).toString()) },
        { label: "Privacy", click: () => openExternal(new URL("/privacy", APP_URL).toString()) },
        { label: "Terms", click: () => openExternal(new URL("/terms", APP_URL).toString()) },
      ],
    },
  ];
  return Menu.buildFromTemplate(template);
}

// ---------- Permissions and downloads ----------
function secureSession() {
  const ses = session.defaultSession;
  // Camera (QR scanner, AR, selfie search) and clipboard for our own pages only; everything else is refused.
  const ALLOWED = new Set(["media", "clipboard-sanitized-write", "fullscreen", "pointerLock"]);
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details.requestingUrl || wc.getURL();
    if (!isOurs(origin) || !ALLOWED.has(permission)) return callback(false);
    if (permission === "media") {
      // Video only: the site never needs the microphone.
      if ((details.mediaTypes || []).includes("audio")) return callback(false);
      if (process.platform === "darwin" && systemPreferences.getMediaAccessStatus("camera") !== "granted") {
        void systemPreferences.askForMediaAccess("camera").then((ok) => callback(ok));
        return;
      }
    }
    callback(true);
  });
  ses.setPermissionCheckHandler((_wc, permission, origin) => isOurs(origin) && ALLOWED.has(permission));

  // Downloads go to Downloads/ShotHut without a dialog each time, with progress on the taskbar / Dock.
  ses.on("will-download", (_e, item) => {
    const dir = path.join(app.getPath("downloads"), "ShotHut");
    fs.mkdirSync(dir, { recursive: true });
    const name = item.getFilename().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") || "photo.jpg";
    const ext = path.extname(name);
    let target = path.join(dir, name);
    for (let i = 2; fs.existsSync(target); i++) target = path.join(dir, `${path.basename(name, ext)} (${i})${ext}`);
    item.setSavePath(target);
    item.on("updated", () => {
      const total = item.getTotalBytes();
      if (win && total > 0) win.setProgressBar(item.getReceivedBytes() / total);
    });
    item.once("done", (_ev, state) => {
      win?.setProgressBar(-1);
      if (state !== "completed") return;
      if (Notification.isSupported()) {
        const n = new Notification({ title: "Saved", body: `${path.basename(target)} is in Downloads › ShotHut`, silent: true });
        n.on("click", () => shell.showItemInFolder(target));
        n.show();
      }
    });
  });
}

// Belt and braces: no other windows, webviews or navigation to unknown places, from any web contents.
app.on("web-contents-created", (_e, contents) => {
  contents.on("will-attach-webview", (e) => e.preventDefault());
});

app.whenReady().then(() => {
  nativeTheme.themeSource = "dark";
  secureSession();
  Menu.setApplicationMenu(appMenu());
  createWindow(pendingLink);
  pendingLink = null;
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
