import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { safeRedirectTarget } from "@/lib/utils";

type VerifyEmailPageProps = {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
};

function resolveCallbackUrl(
  value: string | string[] | undefined,
): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export default async function VerifyEmailPage({
  searchParams,
}: VerifyEmailPageProps) {
  const rawCallbackUrl = resolveCallbackUrl((await searchParams).callbackUrl);
  // Without a callback the page keeps its original "Go to sign in" behavior.
  const continueHref = rawCallbackUrl
    ? safeRedirectTarget(rawCallbackUrl)
    : "/sign-in";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email verified</CardTitle>
        <CardDescription>
          Your email address has been confirmed. You&apos;re all set to sign in.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <Link href={continueHref} className={buttonVariants({ className: "w-full" })}>
          {rawCallbackUrl ? "Continue" : "Go to sign in"}
        </Link>
      </CardFooter>
    </Card>
  );
}
