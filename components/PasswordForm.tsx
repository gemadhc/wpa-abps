"use client";

import { useState } from "react";
import { CheckCircle2, Eye, EyeOff } from "lucide-react";
import { updatePassword } from "@/actions/employee";
import { useSession } from "@/helpers/session";
import { userMessage } from "@/lib/api";

// Same rules as the server (v2_abps_erp_api util/passwords.js) and the office app
const RULES = [
  { id: "length", label: "At least 8 characters", test: (p: string) => p.length >= 8 },
  { id: "letter", label: "At least one letter", test: (p: string) => /[A-Za-z]/.test(p) },
  { id: "number", label: "At least one number", test: (p: string) => /[0-9]/.test(p) },
];

/**
 * mode "setup":  after the office reset the password (temporary password) -> choose your own
 * mode "change": signed in normally -> change it (needs the current password)
 */
export default function PasswordForm({ mode, onCancel }: { mode: "setup" | "change"; onCancel?: () => void }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<"ready" | "success" | "signin-again">("ready");
  const { signIn, signOut } = useSession();

  const changing = mode === "change";
  const passed = RULES.map((r) => ({ ...r, ok: r.test(password) }));
  const allPassed = passed.every((r) => r.ok);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError("");
    if (changing && !current) return setError("Enter your current password.");
    if (!allPassed) return setError("The password doesn't meet all the requirements yet.");
    if (password !== confirm) return setError("Passwords do not match.");

    setLoading(true);
    try {
      const data: any = await updatePassword(password, changing ? current : undefined);
      if (data?.token && data?.user) {
        // the server signed this phone back in (and signed out every other device)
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

  const inputClass = "w-full rounded-lg border border-slate-300 p-3 text-base";

  if (status === "success") {
    return (
      <div className="flex flex-col items-center justify-center text-center">
        <CheckCircle2 className="mb-4 h-16 w-16 text-green-600" />
        <h2 className="text-2xl font-bold">Password saved</h2>
        <p className="mt-2 text-gray-600">{changing ? "Other devices were signed out." : "Taking you to your stops..."}</p>
      </div>
    );
  }
  if (status === "signin-again") {
    return (
      <h2 className="text-center text-lg italic">
        New password set successfully. <br /> Please sign in again using your new password.
      </h2>
    );
  }

  return (
    <div>
      <h1 className="mb-1 text-2xl font-bold">{changing ? "Change Password" : "Set Password"}</h1>
      <p className="mb-6 text-sm text-slate-600">
        {changing
          ? "Other phones and computers signed in as you will be signed out."
          : "Choose your own password to replace the temporary one the office gave you."}
      </p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
        {changing && (
          <div>
            <label htmlFor="current-password" className="mb-1 block font-medium">Current Password</label>
            <input id="current-password" type={show ? "text" : "password"} autoComplete="current-password"
              className={inputClass} value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </div>
        )}

        <div>
          <label htmlFor="new-password" className="mb-1 block font-medium">New Password</label>
          <div className="relative">
            <input id="new-password" type={show ? "text" : "password"} autoComplete="new-password"
              className={`${inputClass} pr-12`} value={password} onChange={(e) => setPassword(e.target.value)}
              aria-describedby="password-rules" required />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide passwords" : "Show passwords"}
              aria-pressed={show} className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-slate-500">
              {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
          <ul id="password-rules" className="mt-2 space-y-0.5 text-sm" aria-live="polite">
            {passed.map((r) => (
              <li key={r.id} className={r.ok ? "text-green-700" : "text-slate-600"}>
                {r.ok ? "✓" : "•"} {r.label}<span className="sr-only">{r.ok ? " (met)" : " (not met)"}</span>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <label htmlFor="confirm-password" className="mb-1 block font-medium">Confirm Password</label>
          <input id="confirm-password" type={show ? "text" : "password"} autoComplete="new-password"
            className={inputClass} value={confirm} onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={confirm.length > 0 && confirm !== password} required />
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <button type="submit" disabled={loading}
          className="flex min-h-12 items-center justify-center gap-2 rounded-lg bg-slate-700 py-2 font-semibold text-white disabled:opacity-50">
          {loading && <span className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />}
          {loading ? "Saving..." : changing ? "Change Password" : "Set Password"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={loading}
            className="min-h-12 rounded-lg border border-slate-300 py-2 text-slate-700">Cancel</button>
        )}
      </form>
    </div>
  );
}
