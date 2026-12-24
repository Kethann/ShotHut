import "server-only";
import { z } from "zod";
import { q } from "@/backend/database/query";
import { APP_TZ } from "@/shared/utils";

/** Device types and systems a visit can report (the same lists the database accepts). */
export const DEVICES = ["phone", "tablet", "desktop"] as const;
export const SYSTEMS = ["iOS", "iPadOS", "Android", "Windows", "macOS", "ChromeOS", "Linux", "Other"] as const;
export type DeviceKind = (typeof DEVICES)[number];
export type SystemKind = (typeof SYSTEMS)[number];

export const DeviceFields = z.object({ device: z.enum(DEVICES), os: z.enum(SYSTEMS) });

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** Counts one visit by device (aggregate only). Never throws: a missed count must not break viewing. */
export async function recordViewDevice(kind: "project" | "event", id: string, device: DeviceKind, os: SystemKind): Promise<void> {
  await q("select public.record_view_device($1, $2::uuid, $3::date, $4, $5)", [kind, id, dayFmt.format(new Date()), device, os]).catch((e: unknown) =>
    console.error("view-devices", e),
  );
}

export interface DeviceStat {
  device: DeviceKind;
  os: SystemKind;
  views: number;
}

/** All-time visits by device and system for one album or event, scoped to the studio. */
export function deviceStats(kind: "project" | "event", id: string, tenantId: string): Promise<DeviceStat[]> {
  const col = kind === "project" ? "project_id" : "event_id";
  return q<DeviceStat>(
    `select device, os, sum(views)::int as views from public.view_device_stats
      where ${col} = $1 and tenant_id = $2 group by device, os order by views desc`,
    [id, tenantId],
  );
}
