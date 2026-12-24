"use client";
import { useRouter } from "next/navigation";
import { createProject } from "@/app/studio/actions";
import { ProjectDetailsForm, toActionInput } from "@/frontend/components/studio/project-details-form";
import { useToast } from "@/frontend/components/ui/toast";
import { applyPreset, endOfDayInput } from "@/shared/expiry";

export function NewAlbumForm({ showSubClient, importQuery, defaultTitle }: { showSubClient: boolean; importQuery: string | null; defaultTitle: string }) {
  const router = useRouter();
  const toast = useToast();
  return (
    <ProjectDetailsForm
      showSubClient={showSubClient}
      submitLabel="Continue to photos"
      initial={{
        title: defaultTitle,
        client_name: "",
        client_whatsapp: "",
        event_date: "",
        sub_client_name: "",
        project_type: "wedding_album",
        expires_local: endOfDayInput(applyPreset("1y", null)!),
        auto_whatsapp_remind: true,
      }}
      onSubmit={async (v) => {
        const r = await createProject(toActionInput(v));
        if (!r.ok) {
          toast(r.error, "error");
          return;
        }
        router.push(`/studio/projects/${r.data.id}?step=2${importQuery ? `&${importQuery}` : ""}`);
      }}
    />
  );
}
