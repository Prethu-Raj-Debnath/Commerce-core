"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";

export function GoogleSignInButton({
  callbackURL = "/",
}: {
  callbackURL?: string;
}) {
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    // On success better-auth redirects the browser to Google, so there is no
    // success branch to handle here.
    await authClient.signIn.social({ provider: "google", callbackURL });
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      disabled={loading}
      onClick={handleClick}
    >
      {loading ? "Redirecting..." : "Continue with Google"}
    </Button>
  );
}
