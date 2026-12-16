"use client";
import { useEffect, useState, useTransition } from "react";
import { Eye, EyeOff, GitMerge, Trash2 } from "lucide-react";
import { erasePerson, mergePeople, updatePerson } from "@/app/studio/events/people-actions";
import { personName, ROLE_LABEL } from "@/components/photos/people-rail";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import type { Person, PersonRole } from "@/lib/people";
import { cn } from "@/lib/utils";

/** Studio: name a face, tag the role, hide a photobomber, or merge two looks of the same person. */
export function PersonSheet({
  eventId,
  person,
  people,
  onClose,
  onChanged,
}: {
  eventId: string;
  person: Person | null;
  people: Person[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [label, setLabel] = useState("");
  const [role, setRole] = useState<PersonRole | null>(null);
  const [merging, setMerging] = useState(false);
  const [pending, start] = useTransition();

  useEffect(() => {
    setLabel(person?.label ?? "");
    setRole(person?.role_tag ?? null);
    setMerging(false);
  }, [person]);

  if (!person) return null;
  const others = people.filter((p) => p.id !== person.id);

  const save = (patch: Parameters<typeof updatePerson>[2], ok: string, close = true) =>
    start(async () => {
      const r = await updatePerson(eventId, person.id, patch);
      if (!r.ok) return toast(r.error, "error");
      toast(ok);
      onChanged();
      if (close) onClose();
    });

  return (
    <Sheet open={!!person} onClose={onClose} title={personName(person, "Person")}>
      {merging ? (
        <div className="space-y-3">
          <p className="text-sm text-white/60">Same person in another look? Pick them to join their photos.</p>
          <div className="grid max-h-[50vh] grid-cols-4 gap-3 overflow-y-auto">
            {others.map((o) => (
              <button
                key={o.id}
                disabled={pending}
                onClick={() =>
                  start(async () => {
                    const r = await mergePeople(eventId, person.id, o.id);
                    if (!r.ok) return toast(r.error, "error");
                    toast("Merged into one person.");
                    onChanged();
                    onClose();
                  })
                }
                className="flex flex-col items-center gap-1.5 rounded-2xl p-1.5 hover:bg-white/8"
              >
                {o.avatar_url ? <img src={o.avatar_url} alt="" className="h-14 w-14 rounded-full object-cover" /> : <span className="h-14 w-14 rounded-full bg-white/10" />}
                <span className="w-full truncate text-center text-[11px] font-semibold text-white/75">{personName(o) || `${o.photo_count} photos`}</span>
              </button>
            ))}
          </div>
          <Button variant="ghost" className="w-full" onClick={() => setMerging(false)}>
            Back
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            {person.avatar_url ? <img src={person.avatar_url} alt="" className="h-20 w-20 rounded-full object-cover ring-1 ring-white/10" /> : null}
            <p className="text-sm text-white/60">
              In <b className="text-white">{person.photo_count}</b> photo{person.photo_count === 1 ? "" : "s"}
              {person.is_hidden ? " · hidden from guests" : ""}
            </p>
          </div>
          <Field label="Name">
            <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Priya" maxLength={80} />
          </Field>
          <div>
            <p className="mb-2 text-sm font-semibold text-white/85">Role</p>
            <div className="grid grid-cols-4 gap-1.5">
              {(Object.keys(ROLE_LABEL) as PersonRole[]).map((r) => (
                <button
                  key={r}
                  onClick={() => setRole(role === r ? null : r)}
                  className={cn("h-10 rounded-xl text-sm font-semibold transition", role === r ? "bg-white text-ink-950" : "bg-white/8 hover:bg-white/12")}
                  aria-pressed={role === r}
                >
                  {ROLE_LABEL[r]}
                </button>
              ))}
            </div>
          </div>
          <Button className="w-full" size="lg" loading={pending} onClick={() => save({ label, role_tag: role }, "Saved.")}>
            Save
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="glass" disabled={pending} onClick={() => save({ is_hidden: !person.is_hidden }, person.is_hidden ? "Visible to guests again." : "Hidden from guests.")}>
              {person.is_hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />} {person.is_hidden ? "Show" : "Hide"}
            </Button>
            <Button variant="glass" disabled={pending || !others.length} onClick={() => setMerging(true)}>
              <GitMerge className="h-4 w-4" /> Merge
            </Button>
          </div>
          <Button
            variant="ghost"
            className="w-full text-red-300"
            disabled={pending}
            onClick={() => {
              if (!confirm("Erase this person's face data? Their photos stay in the gallery, but they won't be findable by face. Use this when a guest asks to be removed.")) return;
              start(async () => {
                const r = await erasePerson(eventId, person.id);
                if (!r.ok) return toast(r.error, "error");
                toast("Face data erased.");
                onChanged();
                onClose();
              });
            }}
          >
            <Trash2 className="h-4 w-4" /> Erase face data
          </Button>
        </div>
      )}
    </Sheet>
  );
}
