"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { authClient } from "@/lib/auth/client";

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMessage, setErrorMessage] = useState("");

  // If no token in URL, the link is invalid or already used
  useEffect(() => {
    if (!token) {
      setStatus("error");
      setErrorMessage("Invalid or expired reset link. Please request a new one.");
    }
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      setStatus("error");
      return;
    }

    if (password.length < 8) {
      setErrorMessage("Password must be at least 8 characters.");
      setStatus("error");
      return;
    }

    setStatus("loading");
    setErrorMessage("");

    const { error } = await authClient.resetPassword({
      newPassword: password,
      token: token!,
    });

    if (error) {
      setStatus("error");
      setErrorMessage(error.message ?? "Something went wrong. The link may have expired.");
      return;
    }

    // Success — DEC-023: revokeSessionsOnPasswordReset: true means all other
    // sessions are now invalid. Redirect to sign-in.
    setStatus("success");
    setTimeout(() => router.push("/sign-in"), 2000);
  }

  return (
    <main style={{ maxWidth: 400, margin: "100px auto", fontFamily: "sans-serif" }}>
      <h1>Reset your password</h1>

      {status === "success" ? (
        <p style={{ color: "green" }}>
          Password updated. Redirecting to sign in...
        </p>
      ) : (
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <label htmlFor="password">New password</label>
            <br />
            <input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={status === "loading" || !token}
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </div>

          <div>
            <label htmlFor="confirmPassword">Confirm new password</label>
            <br />
            <input
              id="confirmPassword"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              disabled={status === "loading" || !token}
              style={{ width: "100%", padding: 8, marginTop: 4 }}
            />
          </div>

          {status === "error" && (
            <p style={{ color: "red", margin: 0 }}>{errorMessage}</p>
          )}

          <button
            type="submit"
            disabled={status === "loading" || !token}
            style={{ padding: "10px 16px", cursor: "pointer" }}
          >
            {status === "loading" ? "Updating..." : "Update password"}
          </button>
        </form>
      )}
    </main>
  );
}

// useSearchParams() requires Suspense in Next.js App Router
export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<p style={{ fontFamily: "sans-serif", margin: 100 }}>Loading...</p>}>
      <ResetPasswordForm />
    </Suspense>
  );
}