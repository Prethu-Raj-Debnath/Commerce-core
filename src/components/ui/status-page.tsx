import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Shared shell for standalone status screens (404s and error boundaries).
 * Server-safe on purpose: error boundaries import it from client components,
 * `not-found` files import it from server components.
 */
export function StatusPage({
  icon: Icon,
  title,
  description,
  note,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-20 text-center sm:py-28">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-6" aria-hidden />
      </span>
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-balance text-muted-foreground">{description}</p>
      {children ? (
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {children}
        </div>
      ) : null}
      {note ? (
        <p className="mt-6 text-xs text-muted-foreground">{note}</p>
      ) : null}
    </div>
  );
}
