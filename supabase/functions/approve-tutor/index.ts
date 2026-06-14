import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { pendingTutorId, password } = await req.json();

    if (!pendingTutorId || !password) {
      return new Response(
        JSON.stringify({ error: "Missing pendingTutorId or password" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // 1. Fetch the pending tutor record
    const { data: pending, error: fetchErr } = await supabaseAdmin
      .from("pending_tutors")
      .select("*")
      .eq("id", pendingTutorId)
      .single();

    if (fetchErr || !pending) {
      return new Response(
        JSON.stringify({ error: "Pending tutor not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2. Try to create the auth user — if email already exists, find and reuse them
    let authUserId = null;

    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email: pending.email,
      password,
      email_confirm: true,
    });

    let isReactivation = false;

    if (authErr) {
      if (authErr.code === "email_exists") {
        // Find the existing auth user by email
        console.log("Email exists, looking up existing auth user...");
        const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
        const existingUser = listData?.users?.find(
          u => u.email?.toLowerCase() === pending.email.toLowerCase()
        );

        if (!existingUser) {
          return new Response(
            JSON.stringify({ error: "Email already registered but could not locate the account. Please delete it from Supabase Auth and try again." }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        // Check if this is a previously archived tutor re-applying
        const { data: existingRole } = await supabaseAdmin
          .from("staff_roles")
          .select("archived_at")
          .eq("id", existingUser.id)
          .maybeSingle();

        isReactivation = !!existingRole?.archived_at;

        // Update password and unban if archived
        await supabaseAdmin.auth.admin.updateUserById(existingUser.id, {
          password,
          email_confirm: true,
          ban_duration: isReactivation ? "none" : undefined,
        });

        authUserId = existingUser.id;
        console.log(
          isReactivation
            ? `Reactivating archived tutor: ${authUserId}`
            : `Reusing existing auth user: ${authUserId}`
        );
      } else {
        return new Response(
          JSON.stringify({ error: "Auth error: " + authErr.message }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    } else {
      authUserId = authData.user.id;
    }

    // 3. Upsert into staff_roles — clears archived_at for reactivations,
    //    stores last_password so admin can view/copy credentials.
    const { error: roleErr } = await supabaseAdmin.from("staff_roles").upsert({
      id:          authUserId,
      role:        "teacher",
      status:      "active",
      full_name:   pending.full_name,
      email:       pending.email,
      last_password: password,
      archived_at: null,
    }, { onConflict: "id" });

    if (roleErr) {
      console.error("staff_roles upsert error:", roleErr);
      return new Response(
        JSON.stringify({ error: "Role insert failed: " + roleErr.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 4. Delete the pending record
    await supabaseAdmin.from("pending_tutors").delete().eq("id", pendingTutorId);

    return new Response(
      JSON.stringify({ success: true, tutorId: authUserId, isReactivation }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (err) {
    console.error("approve-tutor unhandled error:", err);
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
