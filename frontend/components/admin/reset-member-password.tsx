"use client";
import { useState, useTransition } from "react";
import { Copy, KeyRound } from "lucide-react";
import { adminResetMemberPassword } from "@/app/super-admin/actions";
import { tempPassword } from "@/frontend/components/studio/team-card";
import { Button } from "@/frontend/components/ui/button";
import { Sheet } from "@/frontend/components/ui/sheet";
import { useToast } from "@/frontend/components/ui/toast";
import { copyText } from "@/frontend/browser/clipboard";

/** Super admin: give a studio member (often a locked-out owner) a new temporary password. */
export function ResetMemberPassword({ tenantId, member }: { tenantId: string; member: { id: string; name: string; email: string | null } }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [password, setPassword] = useState<string | null>(null);

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={pending}
        aria-label={`Reset password for ${member.name}`}
        onClick={() => {
          if (!confirm(`Set a new temporary password for ${member.name}? Their current password stops working.`)) return;
          start(async () => {
            const pw = tempPassword();
            const r = await adminResetMemberPassword(tenantId, member.id, pw);
            if (!r.ok) return toast(r.error, "error");
            setPassword(pw);
          });
        }}
      >
        <KeyRound className="h-4 w-4" aria-hidden /> Reset
      </Button>
      <Sheet open={!!password} onClose={() => setPassword(null)} title="New temporary password">
        <div className="space-y-4">
          <p className="text-sm text-white/65">Send this to {member.name} privately. They can change it in Settings after signing in.</p>
          <div className="rounded-2xl bg-white/8 p-4 text-sm">
            <p className="text-white/55">Email</p>
            <p className="break-all font-semibold">{member.email ?? "—"}</p>
            <p className="mt-3 text-white/55">Password</p>
            <p className="select-all font-mono text-lg">{password}</p>
          </div>
          <Button
            variant="glass"
            className="w-full"
            onClick={async () => {
              if (password && (await copyText(`Email: ${member.email ?? ""}\nPassword: ${password}`))) toast("Copied");
              else toast("Couldn't copy. Select the password and copy it manually.", "error");
            }}
          >
            <Copy className="h-4 w-4" aria-hidden /> Copy email and password
          </Button>
          <p className="text-xs text-white/45">This password isn&apos;t shown again after you close this.</p>
        </div>
      </Sheet>
    </>
  );
}
