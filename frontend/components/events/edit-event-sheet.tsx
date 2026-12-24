"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { updateLiveEvent } from "@/app/studio/events/actions";
import { Button } from "@/frontend/components/ui/button";
import { Field, Input } from "@/frontend/components/ui/input";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";

export function EditEventSheet({ event, onClose }: {
  event: { id: string; title: string; couple_names: string | null; event_date: string | null; venue_name: string | null };
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState({ title: event.title, couple_names: event.couple_names ?? "", event_date: event.event_date?.slice(0, 10) ?? "", venue_name: event.venue_name ?? "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await updateLiveEvent(event.id, form);
      if (!result.ok) return setError(result.error);
      toast("Event details saved.");
      router.refresh();
      onClose();
    } catch {
      setError("Couldn't save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <Sheet open onClose={() => { if (!saving) onClose(); }} title="Edit event">
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={saving} className="space-y-4">
          <Field label="Event name"><Input autoFocus required maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Couple / host"><Input maxLength={160} value={form.couple_names} onChange={(e) => setForm({ ...form, couple_names: e.target.value })} /></Field>
            <Field label="Event date"><Input type="date" value={form.event_date} onChange={(e) => setForm({ ...form, event_date: e.target.value })} /></Field>
          </div>
          <Field label="Venue"><Input maxLength={160} value={form.venue_name} onChange={(e) => setForm({ ...form, venue_name: e.target.value })} /></Field>
        </fieldset>
        <p className="text-xs text-white/50">Your existing gallery link and guest QR stay the same.</p>
        {error ? <p role="alert" className="text-sm text-bad-soft">{error}</p> : null}
        <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-4">
          <Button variant="glass" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving} disabled={!form.title.trim()}>Save changes</Button>
        </div>
      </form>
    </Sheet>
  );
}
