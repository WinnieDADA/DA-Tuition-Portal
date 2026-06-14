// supabase/functions/set-student-password/index.ts
//
// Creates or updates the Supabase Auth user for a student, then marks the
// profile row as having a password (has_password = true).
//
// Body: { student_id: string, password: string }

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const { student_id, password } = await req.json();
    if (!student_id || !password) {
      return respond({ error: "student_id and password are required" }, 400);
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const syntheticEmail = `${student_id}@students.datuition.local`;

    // ── Step 1: try to create a brand-new Auth user ──────────────────────────
    // If the account already exists, Auth returns an error and we fall through
    // to look up the existing user ID via the SQL helper.
    const { data: createData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email:         syntheticEmail,
      password,
      email_confirm: true,
    });

    let authUserId: string;

    if (!createError) {
      // Freshly created
      authUserId = createData.user.id;
    } else {
      // User already exists (or some other error) — look them up by email
      const { data: existingId, error: rpcError } = await supabaseAdmin.rpc(
        "get_auth_user_id_by_email",
        { p_email: syntheticEmail },
      );

      if (rpcError || !existingId) {
        // RPC unavailable (migration not yet run) — return the original error
        return respond({
          error: `Could not create or find Auth user: ${createError.message}. ` +
                 `Make sure migration 008_student_auth_columns.sql has been run in Supabase.`,
        }, 500);
      }

      authUserId = existingId as string;

      // ── Update the existing user's password ─────────────────────────────
      const { error: updateAuthError } = await supabaseAdmin.auth.admin.updateUserById(
        authUserId,
        { password, email_confirm: true },
      );
      if (updateAuthError) return respond({ error: updateAuthError.message }, 500);
    }

    // ── Step 2: sync auth_user_id + flags back to the profile row ───────────
    const { error: profileError } = await supabaseAdmin
      .from("profiles")
      .update({
        auth_user_id:         authUserId,
        has_password:         true,
        must_change_password: false,
      })
      .eq("student_id", student_id);

    if (profileError) {
      // Columns might not exist yet — still return ok since Auth is set up
      console.warn("profiles update failed (columns may be missing):", profileError.message);
    }

    return respond({ ok: true });
  } catch (err) {
    console.error("set-student-password error:", err);
    return respond({ error: String(err) }, 500);
  }
});
