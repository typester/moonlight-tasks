// The browser's notifications, through a service worker that does nothing else (Android's Chrome shows a page's
// notifications only through one), and a short chime played by the page.

export type Permission = NotificationPermission | "unsupported";

export function permission(): Permission {
  if (typeof window === "undefined" || !("Notification" in window) || !("serviceWorker" in navigator)) return "unsupported";
  return Notification.permission;
}

let registration: Promise<ServiceWorkerRegistration> | null = null;

function worker(): Promise<ServiceWorkerRegistration> {
  registration ??= navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready);
  return registration;
}

/** Asks for permission (from a click) and readies the worker. */
export async function enableNotifications(): Promise<Permission> {
  if (permission() === "unsupported") return "unsupported";
  unlockSound();
  const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  if (p === "granted") await worker();
  return p;
}

export async function showNotification(title: string, body: string, tag: string): Promise<boolean> {
  if (permission() !== "granted") return false;
  const reg = await worker();
  await reg.showNotification(title, { body, tag, icon: "/icon-192.png" });
  return true;
}

let audio: AudioContext | null = null;

/** Browsers start sound only after a click or key press; any one of them on the page unlocks it. */
export function unlockSound() {
  try {
    audio ??= new AudioContext();
    void audio.resume();
  } catch {
    audio = null;
  }
}

/** Two soft notes, rising. */
export function chime() {
  if (!audio || audio.state !== "running") return;
  const start = audio.currentTime + 0.02;
  [880, 1318.5].forEach((freq, i) => {
    const t = start + i * 0.14;
    const osc = audio!.createOscillator();
    const gain = audio!.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    osc.connect(gain).connect(audio!.destination);
    osc.start(t);
    osc.stop(t + 0.6);
  });
}
