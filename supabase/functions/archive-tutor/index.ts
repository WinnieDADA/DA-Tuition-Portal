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
    const { tutorId } = await req.json();

    if (!tutorId) {
      return new Response(
        JSON.stringify({ error: "Missing tutorId" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // 1. Verify the calling user is an admin
    const authHeader = req.headers.get("Authorization") ?? "";
    const callerToken = authHeader.replace("Bearer ", "");
    const { data: { user: callerUser }, error: callerErr } =
      await supabaseAdmin.auth.getUser(callerToken);

    if (callerErr || !callerUser) {
      return new Response(
        JSON.stringify({ error: "Unauthorised" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const { data: callerRole } = await supabaseAdmin
      .from("staff_roles")
      .select("role")
      .eq("id", callerUser.id)
      .single();

    if (callerRole?.role !== "admin") {
      return new Response(
        JSON.stringify({ error: "Only admins can archive tutors" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2. Fetch the tutor's staff_roles row to confirm they exist and are active
    const { data: tutor, error: tutorErr } = await supabaseAdmin
      .from("staff_roles")
      .select("id, full_name, email, archived_at")
      .eq("id", tutorId)
      .single();

    if (tutorErr || !tutor) {
      return new Response(
        JSON.stringify({ error: "Tutor not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (tutor.archived_at) {
      return new Response(
        JSON.stringify({ error: "Tutor is already archived" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 3. Ban at the auth level — prevents login immediately.
    //    876600 hours ≈ 100 years (effectively permanent until explicitly lifted).
    const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(
      tutorId,
      { ban_duration: "876600h" },
    );

    if (banErr) {
      console.error("Auth ban failed:", banErr);
      return new Response(
        JSON.stringify({ error: "Failed to revoke login access: " + banErr.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 4. Mark as archived in staff_roles (only after auth ban succeeds)
    const { error: archiveErr } = await supabaseAdmin
      .from("staff_roles")
      .update({
        archived_at: new Date().toISOString(),
        status: "archived",
      })
      .eq("id", tutorId);

    if (archiveErr) {
      // Auth is banned but DB update failed — log loudly, still return error
      // so admin knows to retry (the ban stays, which is safe).
      console.error("staff_roles archive update failed:", archiveErr);
      return new Response(
        JSON.stringify({
          error: "Login access revoked but database update failed: " + archiveErr.message +
            ". Run the archive action again to complete.",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    console.log(`Tutor ${tutor.full_name} (${tutorId}) archived by admin ${callerUser.id}`);

    return new Response(
      JSON.stringify({ success: true, tutorId }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (err) {
    console.error("archive-tutor unhandled error:", err);
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
