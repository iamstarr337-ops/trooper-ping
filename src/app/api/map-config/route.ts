import { NextResponse } from "next/server";
import { mapillaryAccessToken } from "@/lib/mapillary";

export const dynamic = "force-dynamic";

/**
 * Public map feature flags. Mapillary coverage tiles need the client token
 * in the browser; it is returned only when the server env var is set.
 * Graph API lookups stay on /api/streetview and never require this token
 * on the client.
 */
export async function GET() {
  const token = mapillaryAccessToken();
  return NextResponse.json(
    {
      mapillaryEnabled: Boolean(token),
      mapillaryAccessToken: token,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
