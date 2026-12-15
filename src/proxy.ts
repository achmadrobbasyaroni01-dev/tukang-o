import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  const supabaseResponse = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (!user || error) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth";
    return NextResponse.redirect(url);
  }

  // Ambil profil dari sumber data tepercaya (database) untuk otorisasi.
  // localStorage tidak dipercaya sebagai sumber otorisasi.
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, approval_status, is_active")
    .eq("id", user.id)
    .single();

  if (profile) {
    const role = String(profile.role ?? "").toUpperCase();
    const approvalStatus = profile.approval_status ?? "approved";

    // Akun dinonaktifkan: hanya boleh melihat halaman status di "/".
    if (profile.is_active === false) {
      const url = request.nextUrl.clone();
      if (url.pathname !== "/" && url.pathname !== "/auth") {
        url.pathname = "/";
        return NextResponse.redirect(url);
      }
      return supabaseResponse;
    }

    // TUKANG pending atau rejected hanya boleh akses halaman informasi masing-masing.
    // Aplikasi ini memakai state routing client-side pada "/" (halaman /tukang-pending
    // dan /tukang-rejected adalah state, bukan route Next.js). Karena itu jangan
    // redirect ke path yang tidak punya route fisik (akan menghasilkan 404);
    // cukup kembalikan ke "/" dan biarkan guard client menampilkan halaman status.
    if (role === "TUKANG" && approvalStatus !== "approved") {
      const url = request.nextUrl.clone();
      if (url.pathname !== "/" && url.pathname !== "/auth") {
        url.pathname = "/";
        return NextResponse.redirect(url);
      }
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: ["/((?!_next|_vercel|api|auth).*)"],
};
