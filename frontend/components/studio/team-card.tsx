"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, KeyRound, MoreHorizontal, ShieldCheck, Trash2, UserPlus } from "lucide-react";
import { addTeamMember, removeTeamMember, resetTeamPassword, setTeamRole } from "@/app/studio/team-actions";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Card, SectionTitle } from "@/frontend/components/ui/card";
import { Field, Input } from "@/frontend/components/ui/input";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { cn } from "@/shared/utils";
import { copyText } from "@/frontend/browser/clipboard";

export interface TeamMember {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: "creator_admin" | "creator_editor";
}

export function tempPassword(): string {
  const a = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const b = new Uint32Array(10);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => a[x % a.length]).join("");
}

const ROLE_INFO = {
  creator_editor: { label: "Editor", hint: "Builds albums, runs live events. Can't pay, delete events or manage the team." },
  creator_admin: { label: "Owner", hint: "Everything, including payments and the team." },
} as const;

/** Studio team: owners add editors with a temporary password, change roles, reset passwords, remove access. */
export function TeamCard({ members, meId, isOwner, loginUrl, limit }: { members: TeamMember[]; meId: string; isOwner: boolean; loginUrl: string; limit: number }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<TeamMember | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [f, setF] = useState({ full_name: "", email: "", phone: "", role: "creator_editor" as TeamMember["role"], password: "" });

  const copy = (text: string) => {
    void copyText(text).then((ok) => (ok ? toast("Copied") : toast("Couldn't copy. Select the text and copy it manually.", "error")));
  };

  return (
    <Card>
      <SectionTitle
        title="Team"
        hint={`${members.length} of ${limit} login${limit === 1 ? "" : "s"} used`}
        action={
          isOwner ? (
            <Button
              size="sm"
              disabled={members.length >= limit}
              title={members.length >= limit ? "All logins on your plan are in use" : undefined}
              onClick={() => {
                setF({ full_name: "", email: "", phone: "", role: "creator_editor", password: tempPassword() });
                setAdding(true);
              }}
            >
              <UserPlus className="h-4 w-4" /> Add
            </Button>
          ) : null
        }
      />
      <ul className="divide-y divide-white/8">
        {members.map((m) => (
          <li key={m.id} className="flex items-center gap-3 py-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/8 text-sm font-bold uppercase">{(m.full_name || m.email || "?").slice(0, 1)}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 truncate text-sm font-semibold">
                {m.full_name ?? "—"} {m.id === meId ? <span className="text-xs font-medium text-white/45">you</span> : null}
              </span>
              <span className="block truncate text-xs text-white/50">{m.email}</span>
            </span>
            <Badge tone={m.role === "creator_admin" ? "brand" : "neutral"}>{ROLE_INFO[m.role].label}</Badge>
            {isOwner && m.id !== meId ? (
              <button onClick={() => setMenu(m)} className="grid h-11 w-11 place-items-center rounded-full text-white/60 transition active:scale-90 hover:bg-white/10 hover:text-white" aria-label={`Manage ${m.full_name ?? m.email}`}>
                <MoreHorizontal className="h-5 w-5" />
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {!isOwner ? <p className="mt-2 text-xs text-white/45">Only the studio owner can add or remove team members.</p> : null}

      {/* Add member */}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Add a team member">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await addTeamMember(f);
              if (!r.ok) return toast(r.error, "error");
              setAdding(false);
              setCreated({ email: f.email.trim().toLowerCase(), password: f.password });
              router.refresh();
            });
          }}
        >
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white/6 p-1" role="radiogroup" aria-label="Role">
            {(Object.keys(ROLE_INFO) as TeamMember["role"][]).reverse().map((r) => (
              <button
                type="button"
                key={r}
                role="radio"
                aria-checked={f.role === r}
                onClick={() => setF({ ...f, role: r })}
                className={cn("h-11 rounded-xl text-sm font-semibold transition", f.role === r ? "bg-white text-ink-950" : "text-white/65")}
              >
                {ROLE_INFO[r].label}
              </button>
            ))}
          </div>
          <p className="-mt-2 text-xs text-white/50">{ROLE_INFO[f.role].hint}</p>
          <Field label="Name">
            <Input required value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} placeholder="Ravi Kumar" />
          </Field>
          <Field label="Email (their login)">
            <Input required type="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="ravi@studio.com" />
          </Field>
          <Field label="Phone" hint="Optional">
            <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Temporary password" hint="Min 8 characters">
            <div className="flex gap-2">
              <Input required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="font-mono" />
              <Button type="button" variant="glass" onClick={() => setF({ ...f, password: tempPassword() })}>
                New
              </Button>
            </div>
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={pending}>
            Create login
          </Button>
        </form>
      </Sheet>

      {/* Credentials to share */}
      <Sheet open={!!created} onClose={() => setCreated(null)} title="Login created">
        {created ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-ok-soft">
              <ShieldCheck className="h-4 w-4" /> Send these to them privately. The password won&apos;t be shown again.
            </p>
            {[
              ["Login page", loginUrl],
              ["Email", created.email],
              ["Password", created.password],
            ].map(([k, v]) => (
              <button key={k} onClick={() => copy(v!)} className="flex w-full items-center gap-3 rounded-2xl bg-white/6 px-4 py-3 text-left hover:bg-white/10">
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-white/50">{k}</span>
                  <span className="block truncate font-mono text-sm">{v}</span>
                </span>
                <Copy className="h-4 w-4 shrink-0 text-white/50" />
              </button>
            ))}
            <Button className="w-full" onClick={() => copy(`Login: ${loginUrl}\nEmail: ${created.email}\nPassword: ${created.password}`)}>
              <Copy className="h-4 w-4" /> Copy all
            </Button>
          </div>
        ) : null}
      </Sheet>

      {/* Manage member */}
      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.full_name ?? menu?.email ?? "Team member"}>
        {menu ? (
          <div className="space-y-2">
            <Button
              variant="glass"
              className="w-full justify-start"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const next = menu.role === "creator_admin" ? "creator_editor" : "creator_admin";
                  const r = await setTeamRole(menu.id, next);
                  if (!r.ok) return toast(r.error, "error");
                  toast(`${menu.full_name ?? "Member"} is now ${ROLE_INFO[next].label.toLowerCase()}.`);
                  setMenu(null);
                  router.refresh();
                })
              }
            >
              <ShieldCheck className="h-4 w-4" /> Make {menu.role === "creator_admin" ? "editor" : "owner"}
            </Button>
            <Button
              variant="glass"
              className="w-full justify-start"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const pw = tempPassword();
                  const r = await resetTeamPassword(menu.id, pw);
                  if (!r.ok) return toast(r.error, "error");
                  setCreated({ email: menu.email ?? "", password: pw });
                  setMenu(null);
                })
              }
            >
              <KeyRound className="h-4 w-4" /> Reset password
            </Button>
            <Button
              variant="danger"
              className="w-full justify-start"
              disabled={pending}
              onClick={() => {
                if (!confirm(`Remove ${menu.full_name ?? menu.email}? They won't be able to sign in. Their work stays in the studio.`)) return;
                start(async () => {
                  const r = await removeTeamMember(menu.id);
                  if (!r.ok) return toast(r.error, "error");
                  toast("Removed.");
                  setMenu(null);
                  router.refresh();
                });
              }}
            >
              <Trash2 className="h-4 w-4" /> Remove from team
            </Button>
          </div>
        ) : null}
      </Sheet>
    </Card>
  );
}
