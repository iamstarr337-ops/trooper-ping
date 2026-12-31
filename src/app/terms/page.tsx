import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export const metadata = {
  title: "Terms & Disclaimer — TrooperPing",
};

export default function TermsPage() {
  return (
    <main className="min-h-[100dvh] bg-[#0b0f17] text-zinc-100 px-4 py-8 pt-[calc(env(safe-area-inset-top,0px)+2rem)] pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
      <div className="max-w-lg mx-auto">
        <Link
          href="/"
          className="text-brand-teal text-sm hover:underline mb-6 inline-flex items-center gap-1"
        >
          <ArrowLeft size={16} strokeWidth={2} aria-hidden />
          Back to map
        </Link>
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/brand/logo.png"
            alt="TrooperPing"
            width={72}
            height={72}
            className="h-[72px] w-[72px] rounded-full object-cover ring-1 ring-amber-500/40"
          />
          <div>
            <h1 className="text-2xl font-extrabold mb-0.5">
              Trooper<span className="text-brand-teal">Ping</span>
            </h1>
            <h2 className="text-lg text-zinc-400">Terms & Disclaimer</h2>
          </div>
        </div>

        <div className="space-y-4 text-sm text-zinc-300 leading-relaxed">
          <p>
            TrooperPing is a <strong>crowdsourced</strong> map of user-submitted
            law-enforcement / state-trooper sightings. Content is{" "}
            <strong>user-generated</strong>, unverified, and may be wrong,
            outdated, or incomplete.
          </p>
          <p>
            <strong>Obey all laws.</strong> Do not use this app to evade law
            enforcement, speed, or commit any crime. Sightings are for
            situational awareness only — always drive carefully and legally.
          </p>
          <p>
            <strong>No unsafe driving.</strong> Never interact with the app
            while driving in a way that distracts you. Pull over safely before
            reporting or browsing. You are solely responsible for how you use
            the app.
          </p>
          <p>
            Reports may be anonymous. We may rate-limit, fade, expire, or remove
            pings (including after community flags). Soft fade ~45 minutes; hard
            expire ~2 hours.
          </p>
          <p>
            Provided <strong>as-is</strong> with no warranties. By using
            TrooperPing you agree to these terms and accept all risk. If you
            disagree, do not use the app.
          </p>

          <h3 className="text-zinc-100 font-semibold pt-2">
            Subscriptions, Billing &amp; Cancellation
          </h3>
          <p>
            <strong>TrooperPing Pro</strong> is a{" "}
            <strong>$5.99/month</strong> auto-renewing subscription billed
            through <strong>Stripe</strong>.
          </p>
          <p>
            You can cancel anytime before your next billing date via the in-app{" "}
            <strong>Manage Billing</strong> portal, or by emailing{" "}
            <a
              href="mailto:support@trooperping.com"
              className="text-brand-teal hover:underline"
            >
              support@trooperping.com
            </a>
            . After you cancel, access remains active through the end of the
            current paid billing period.
          </p>
          <p>
            Charges are <strong>non-refundable</strong> for partial billing
            periods except where required by applicable law. If you have a
            billing dispute, please raise it with support first.
          </p>
          <p>
            New Pro trials require a card. The first 100 reporters can start a
            30-day trial; otherwise the trial is 7 days. After the trial, Pro
            bills $5.99/mo unless you cancel. Cancel anytime in Manage Billing.
            One trial is allowed per card and per Stripe email. Invite rewards
            add Pro time only after the invited friend verifies a phone number,
            and each phone number can count once. Complimentary grants issued
            before this change stay active until they expire.
          </p>

          <h3 className="text-zinc-100 font-semibold pt-2">Contact</h3>
          <p>
            Questions, billing support, or legal notices:{" "}
            <a
              href="mailto:support@trooperping.com"
              className="text-brand-teal hover:underline"
            >
              support@trooperping.com
            </a>
            .
          </p>

          <p>
            See also our{" "}
            <Link href="/privacy" className="text-brand-teal hover:underline">
              Privacy Policy
            </Link>
            .
          </p>

          <p className="text-zinc-500 text-xs pt-4">
            MVP build · Not affiliated with any law-enforcement agency.
          </p>
        </div>
      </div>
    </main>
  );
}
