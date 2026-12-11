"use client";

import PasswordForm from "@/components/PasswordForm";

// After the office resets the password: the session provider sends the user here
// (account not activated) until they choose their own password.
export default function Page() {
  return (
    <div className="mx-auto flex h-screen flex-col justify-center bg-white px-5 text-black shadow-2xl">
      <PasswordForm mode="setup" />
    </div>
  );
}
