"use client";
import { useCallback, useEffect, useState } from "react";
import { BellRing, BellOff, Smartphone } from "lucide-react";
import { Alert, Badge, Button, Card } from "@/components/ui";
import { useToast } from "@/components/toast";
import { subscribePushAction, testPushAction, unsubscribePushAction } from "@/app/actions/push";

type State = "loading" | "unsupported" | "needs-install" | "denied" | "off" | "on";

function urlBase64ToUint8Array(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

/** Starea și acțiunile de abonare la notificări push pentru acest dispozitiv. */
function usePush() {
  const toast = useToast();
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState(isIos() && !isStandalone() ? "needs-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") { setState("denied"); return; }
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const sub = await reg.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") {
        setState("on");
        void subscribePushAction(JSON.parse(JSON.stringify(sub))); // reasociază dispozitivul cu contul curent
      } else setState("off");
    } catch { setState("unsupported"); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function enable() {
    setBusy(true);
    try {
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) throw new Error("Notificările push nu sunt configurate pe server.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") { setState(perm === "denied" ? "denied" : "off"); toast.error("Permisiunea pentru notificări nu a fost acordată."); return; }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
      const r = await subscribePushAction(JSON.parse(JSON.stringify(sub)));
      if (!r.ok) { toast.error(r.error); return; }
      setState("on");
      toast.success("Notificările sunt active pe acest dispozitiv.");
    } catch (e) { toast.error((e as Error).message || "Nu am putut activa notificările."); }
    finally { setBusy(false); }
  }
  async function disable() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await unsubscribePushAction(sub.endpoint); await sub.unsubscribe(); }
      setState("off");
      toast.success("Notificările au fost dezactivate pe acest dispozitiv.");
    } catch { toast.error("Nu am putut dezactiva notificările."); }
    finally { setBusy(false); }
  }
  async function test() {
    setBusy(true);
    try { const r = await testPushAction(); r.ok ? toast.success(r.message ?? "Notificare trimisă.") : toast.error(r.error); }
    catch { toast.error("Eroare de conexiune."); }
    finally { setBusy(false); }
  }
  return { state, busy, enable, disable, test };
}

const INSTALL_HELP = "Pe iPhone, notificările funcționează doar din aplicația instalată: deschide site-ul în Safari, apasă Distribuie, apoi „Adaugă pe ecranul principal”, deschide aplicația de pe ecranul principal și revino aici.";

/** Secțiune completă pentru Setări și pagina de notificări. */
export function PushSettings() {
  const { state, busy, enable, disable, test } = usePush();
  return (
    <div className="space-y-3 p-5 text-sm">
      <p className="flex items-center gap-2">Notificări pe acest dispozitiv: {state === "on" ? <Badge tone="ok">active</Badge> : state === "loading" ? <Badge>se verifică…</Badge> : <Badge>inactive</Badge>}</p>
      {state === "needs-install" && <Alert tone="info" title="Instalează aplicația"><span className="flex items-start gap-2"><Smartphone className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{INSTALL_HELP}</span></Alert>}
      {state === "unsupported" && <Alert tone="warn">Acest browser nu permite notificări push. Încearcă Chrome, Safari (iPhone 16.4+, aplicația instalată) sau Firefox.</Alert>}
      {state === "denied" && <Alert tone="warn">Notificările sunt blocate pentru acest site. Le poți permite din setările browserului, apoi reîncarcă pagina.</Alert>}
      <div className="flex flex-wrap gap-2">
        {state === "off" && <Button onClick={enable} disabled={busy}><BellRing className="h-4 w-4" aria-hidden />Activează notificările</Button>}
        {state === "on" && <>
          <Button variant="secondary" onClick={test} disabled={busy}>Trimite o notificare de test</Button>
          <Button variant="ghost" onClick={disable} disabled={busy}><BellOff className="h-4 w-4" aria-hidden />Dezactivează</Button>
        </>}
      </div>
      <p className="text-xs text-muted">Primești pe telefon anunțurile, convocările, reminderele pentru ședințe, voturile și celelalte notificări, chiar dacă aplicația nu este deschisă. Se activează separat pe fiecare dispozitiv.</p>
    </div>
  );
}

/** Invitație scurtă pe dashboard, afișată doar dacă notificările nu sunt încă active. */
export function PushPrompt() {
  const { state, busy, enable } = usePush();
  const [hidden, setHidden] = useState(true);
  useEffect(() => { try { setHidden(localStorage.getItem("cse-push-dismissed") === "1"); } catch { setHidden(false); } }, []);
  if (hidden || (state !== "off" && state !== "needs-install")) return null;
  const dismiss = () => { try { localStorage.setItem("cse-push-dismissed", "1"); } catch { /* ignorat */ } setHidden(true); };
  return (
    <Card className="mb-6 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3 text-sm"><BellRing className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden />
          <div><p className="font-medium">Primește notificările pe telefon</p>
            <p className="text-muted">{state === "needs-install" ? INSTALL_HELP : "Află imediat de convocări, anunțuri și voturi, chiar dacă nu ai aplicația deschisă."}</p></div></div>
        <div className="flex gap-2">
          {state === "off" && <Button size="sm" onClick={enable} disabled={busy}>Activează</Button>}
          <Button size="sm" variant="ghost" onClick={dismiss}>Mai târziu</Button>
        </div>
      </div>
    </Card>
  );
}
