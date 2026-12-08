"use client";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Textarea } from "@/components/ui";
import { deleteCommentAction } from "@/app/actions/comments";
import type { ClientActionResult } from "@/components/action-form";

export function CommentForm({ action }: { action: (fd: FormData) => Promise<ClientActionResult> }) {
  return (
    <ActionForm action={action} resetOnSuccess successMessage="Comentariul a fost adăugat." className="space-y-2">
      <Textarea name="body" rows={2} required maxLength={2000} placeholder="Scrie un comentariu…" aria-label="Comentariu" />
      <div className="flex justify-end"><SubmitButton>Trimite</SubmitButton></div>
    </ActionForm>
  );
}
export function DeleteCommentButton({ id }: { id: string }) {
  return <ConfirmAction size="sm" triggerVariant="ghost" action={deleteCommentAction.bind(null, id)} title="Șterge comentariul" description="Comentariul va dispărea pentru toți." confirmLabel="Șterge">Șterge</ConfirmAction>;
}
