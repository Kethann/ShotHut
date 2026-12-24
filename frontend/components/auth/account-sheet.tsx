"use client";
import { useState } from "react";
import { Eye, EyeOff, LogOut } from "lucide-react";
import { changeMyPassword } from "@/app/account-actions";
import { Button } from "@/frontend/components/ui/button";
import { Field, Input } from "@/frontend/components/ui/input";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";

/** Your account: who is signed in, change password, sign out. */
export function AccountSheet({ open, onClose, who, onSignOut, leaving }: {
  open: boolean;
  onClose: () => void;
  who: string | null;
  onSignOut: () => void;
  leaving: boolean;
}) {
  const toast = useToast();
  const empty = { current: "", next: "", again: "" };
  const [f, setF] = useState(empty);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (f.next !== f.again) return setError("The new passwords don't match.");
    setBusy(true);
    try {
      const r = await changeMyPassword(f.current, f.next);
      if (!r.ok) return setError(r.error);
      setF(empty);
      toast("Password changed.");
      onClose();
    } catch {
      setError("Couldn't change the password. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const type = show ? "text" : "password";
  return (
    <Sheet open={open} onClose={() => { if (!busy) { setError(null); onClose(); } }} title="Your account">
      <div className="space-y-6">
        {who ? <p className="truncate text-sm text-white/60">Signed in as <span className="font-semibold text-white">{who}</span></p> : null}
        <form onSubmit={submit} className="space-y-3">
          <fieldset disabled={busy} className="space-y-3">
            <legend className="mb-1 text-sm font-semibold">Change password</legend>
            <Field label="Current password">
              <Input type={type} autoComplete="current-password" required value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              <Input type={type} autoComplete="new-password" required minLength={8} maxLength={72} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
            </Field>
            <Field label="New password again">
              <Input type={type} autoComplete="new-password" required minLength={8} maxLength={72} value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} />
            </Field>
            <button type="button" onClick={() => setShow((v) => !v)} className="hit relative flex items-center gap-2 text-xs font-semibold text-white/60 hover:text-white">
              {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />} {show ? "Hide passwords" : "Show passwords"}
            </button>
            {error ? <p className="text-sm text-bad" role="alert">{error}</p> : null}
            <Button type="submit" className="w-full" loading={busy}>Change password</Button>
          </fieldset>
        </form>
        <div className="border-t border-white/10 pt-4">
          <Button variant="glass" className="w-full" onClick={onSignOut} disabled={leaving || busy}>
            <LogOut className="h-4 w-4" aria-hidden /> Sign out
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
