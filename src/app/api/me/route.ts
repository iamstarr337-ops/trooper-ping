import { NextResponse } from "next/server";
import { getSessionFromCookies } from "@/lib/session";
import {
  attachReporterCookie,
  resolveReporterIdentity,
} from "@/lib/reporter";
import { isTrustedReporter } from "@/lib/trustStore";

export async function GET() {
  const { session, subscribed } = getSessionFromCookies();
  const identity = resolveReporterIdentity();
  return attachReporterCookie(
    NextResponse.json({
      subscribed,
      customerId: session?.customerId ?? null,
      email: session?.email ?? null,
      status: session?.status ?? "none",
      trustedReporter: isTrustedReporter(identity.reporterId),
    }),
    identity
  );
}
