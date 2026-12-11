"use client";

import { useRouter } from "next/navigation";
import PasswordForm from "@/components/PasswordForm";

// More > Change password (signed in normally). Needs a connection: the server checks the current password.
export default function Page() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md px-5 pb-28 pt-6 text-black">
      <div className="rounded-2xl bg-white p-5">
        <PasswordForm mode="change" onCancel={() => router.push("/more")} />
      </div>
    </div>
  );
}
