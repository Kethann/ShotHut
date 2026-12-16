/** iOS Universal Links: every QR / share link (albums, galleries, picked photos) opens in the app when installed. */
// Read at request time: the key fingerprints / team id are usually set on the live server, not at build time.
export const dynamic = "force-dynamic";

export function GET() {
  const team = process.env.APPLE_TEAM_ID;
  const bundle = process.env.IOS_BUNDLE_ID || "com.shothut.app";
  const body = team
    ? {
        applinks: {
          details: [
            {
              appIDs: [`${team}.${bundle}`],
              components: [
                { "/": "/v/*", comment: "AR albums" },
                { "/": "/gallery/*", comment: "Live event galleries" },
                { "/": "/e/*", comment: "Short event links" },
                { "/": "/s/*", comment: "Picked photos and studio event links" },
                { "/": "/d/*", comment: "One photo" },
                { "/": "/scan", comment: "Scanner" },
              ],
            },
          ],
        },
      }
    : { applinks: { details: [] } };
  return Response.json(body, { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
}
