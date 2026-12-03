"use client";

import { useState } from "react";
import { updatePassword } from "@/actions/employee";
import { useSession } from "@/helpers/session";
import { userMessage } from "@/lib/api";
import { CheckCircle2 } from "lucide-react";

const MIN_LENGTH = 6; // the server enforces the same minimum

export default function Page() {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<"ready" | "success" | "signin-again">("ready");
  // the session provider sends anyone who isn't signed in to /login
  const { signIn, signOut } = useSession();

  const longEnough = password.length >= MIN_LENGTH;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!longEnough) {
      setError("Password does not meet all requirements.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const data = await updatePassword(password);
      if (data?.token && data?.user) {
        // the server signed this phone back in (and signed out every other device):
        // show the confirmation briefly, then the session provider moves on to /
        setStatus("success");
        setTimeout(() => signIn(data), 1200);
      } else {
        // older server without a fresh login in the response: sign in again
        setStatus("signin-again");
        setTimeout(() => signOut(), 3000);
      }
    } catch (err) {
      setError(userMessage(err, "Could not save the new password. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col  h-screen px-5 mx-auto justify-center shadow-2xl text-black bg-white">
      {status === "success" && (
        <div className="flex flex-col items-center justify-center text-center">
          <CheckCircle2 className="w-16 h-16 text-green-600 mb-4" />
          <h2 className="text-2xl font-bold">Password saved</h2>
          <p className="text-gray-600 mt-2">Taking you to your stops...</p>
        </div>
      )}

      {status === "signin-again" && (
        <div className="text-center">
          <h2 className="italic text-lg">
            New password set successfully. <br />
            Please login again using your new password.
          </h2>
        </div>
      )}

      {status === "ready" && (
        <div>
          <h1 className="text-2xl font-bold mb-6">Set Password</h1>

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <div>
              <label htmlFor="new-password" className="block font-medium mb-1">New Password</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                className="w-full border rounded p-2"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <div className="mt-2 text-sm">
                <p className={longEnough ? "text-green-600" : "text-red-600"}>
                  • At least {MIN_LENGTH} characters
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="confirm-password" className="block font-medium mb-1">Confirm Password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                className="w-full border rounded p-2"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
            </div>

            {error && <p className="text-red-600 text-sm">{error}</p>}

            <button
              type="submit"
              disabled={loading}
              className="bg-slate-600 text-white py-2 rounded flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading && (
                <div className="h-5 w-5 border-2 border-white border-t-transparent animate-spin rounded-full"></div>
              )}
              {loading ? "Saving..." : "Set Password"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
