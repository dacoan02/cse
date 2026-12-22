import { MessageCircle } from "lucide-react";

export const metadata = { title: "Chat" };

export default function Page() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center text-muted">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand/10 text-brand"><MessageCircle className="h-8 w-8" aria-hidden /></span>
      <p className="text-base font-medium text-ink">Alege o conversație</p>
      <p className="max-w-xs text-sm">Alege un grup din stânga ca să citești și să scrii mesaje. Sub mesajele tale vezi cine le-a citit.</p>
    </div>
  );
}
