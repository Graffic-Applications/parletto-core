import React from "react";
import { Link } from "react-router-dom";
import { AtSign, Hash, MessagesSquare } from "lucide-react";

const FEATURES = [
  {
    icon: Hash,
    title: "Channels for every topic",
    body: "Keep conversations organized by team, project or interest.",
  },
  {
    icon: MessagesSquare,
    title: "Threads and direct messages",
    body: "Reply in context or talk one-on-one without the noise.",
  },
  {
    icon: AtSign,
    title: "Mentions that reach you",
    body: "Get notified when someone needs you, and only then.",
  },
];

export interface AuthLayoutProps {
  title: string;
  subtitle?: React.ReactNode;
  /** Shown under the card, e.g. "Don't have an account? Sign up". */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared shell for the signed-out pages (login, sign-up, password reset):
 * a brand panel beside the form on large screens, a single column on phones.
 */
export const AuthLayout: React.FC<AuthLayoutProps> = ({
  title,
  subtitle,
  footer,
  children,
}) => {
  return (
    // Scrolls inside the body, which is the height of the safe area and
    // doesn't scroll itself: the form outgrows a phone held sideways
    <div className="h-full overflow-y-auto bg-off-white">
      <div className="min-h-full flex">
        <aside
          className="relative hidden lg:flex lg:w-[45%] xl:w-1/2 flex-col justify-between overflow-hidden bg-parletto-plum p-12 text-off-white"
          data-testid="auth-brand-panel"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-[#fff]/5"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-40 -left-24 h-[28rem] w-[28rem] rounded-full bg-black/10"
          />

          <Link to="/login" className="relative flex items-center gap-3 w-fit">
            <img src="/logo.png" alt="" className="h-11 w-11" />
            <span className="font-serif text-2xl font-semibold">Parletto</span>
          </Link>

          <div className="relative max-w-md">
            <p className="font-serif text-4xl leading-tight">
              Where your team&rsquo;s conversations live.
            </p>
            <ul className="mt-10 space-y-6">
              {FEATURES.map(({ icon: Icon, title: featureTitle, body }) => (
                <li key={featureTitle} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#fff]/10">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-medium">{featureTitle}</p>
                    <p className="mt-1 text-sm text-off-white/75">{body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <p className="relative text-sm text-off-white/60">
            &copy; {new Date().getFullYear()} Parletto
          </p>
        </aside>

        <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:px-8">
          <div className="w-full max-w-md">
            <div className="mb-8 flex flex-col items-center text-center">
              <img
                src="/logo.png"
                alt="Parletto Logo"
                className="mb-6 h-16 w-16 lg:hidden"
              />
              <h1 className="font-serif text-3xl font-semibold text-ink-black">
                {title}
              </h1>
              {subtitle && <p className="mt-2 text-gray-600">{subtitle}</p>}
            </div>

            <div className="rounded-2xl border border-warm-gray bg-white p-6 shadow-sm sm:p-8">
              {children}
            </div>

            {footer && (
              <div className="mt-6 text-center text-sm text-gray-600">
                {footer}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
};

export const authLinkClassName =
  "font-medium text-parletto-plum hover:text-parletto-plum/80 underline-offset-4 hover:underline";
