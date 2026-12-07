"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import AuthPage from "../auth";
import { createClient } from "@/lib/supabase/client";

export default function AuthRoute() {
  const router = useRouter();

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) {
        router.push("/");
      }
    });
  }, [router]);

  return (
    <AuthPage
      onAuthenticated={() => {
        router.push("/");
      }}
    />
  );
}
