import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function VerifyEmailPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Email verified</CardTitle>
        <CardDescription>
          Your email address has been confirmed. You&apos;re all set to sign in.
        </CardDescription>
      </CardHeader>
      <CardFooter>
        <Link href="/sign-in" className={buttonVariants({ className: "w-full" })}>
          Go to sign in
        </Link>
      </CardFooter>
    </Card>
  );
}
