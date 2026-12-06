"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import AuthPage, { readAuthSession } from "../auth";

export default function AuthRoute() {
  const router = useRouter();

  useEffect(() => {
    const session = readAuthSession();
    if (session) {
      router.push("/");
    }
  }, [router]);

  return (
    <AuthPage
      onAuthenticated={() => {
        router.push("/");
      }}
    />
  );
}
