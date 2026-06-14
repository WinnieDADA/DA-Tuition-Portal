import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghjkmnpqrstuvwxyz";
  const arr = new Uint8Array(10);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => chars[b % chars.length]).join("");
}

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

    // Verify caller is admin
    const authHeader = req.headers.get("Authorization") ?? "";
    const { data: { user: callerUser }, error: callerErr } =
      await supabaseAdmin.auth.getUser(authHeader.replace("Bearer ", ""));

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
        JSON.stringify({ error: "Only admins can restore tutors" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Confirm the tutor is actually archived
    const { data: tutor, error: tutorErr } = await supabaseAdmin
      .from("staff_roles")
      .select("id, full_name, email, status")
      .eq("id", tutorId)
      .single();

    if (tutorErr || !tutor) {
      return new Response(
        JSON.stringify({ error: "Tutor not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    if (tutor.status !== "archived") {
      return new Response(
        JSON.stringify({ error: "Tutor is not archived" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const newPassword = generatePassword();

    // Unban auth user and reset password
    const { error: unbanErr } = await supabaseAdmin.auth.admin.updateUserById(tutorId, {
      ban_duration: "none",
      password: newPassword,
      email_confirm: true,
    });

    if (unbanErr) {
      return new Response(
        JSON.stringify({ error: "Failed to restore login access: " + unbanErr.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Clear archived_at and restore active status
    const { error: restoreErr } = await supabaseAdmin
      .from("staff_roles")
      .update({
        archived_at: null,
        status: "active",
        last_password: newPassword,
      })
      .eq("id", tutorId);

    if (restoreErr) {
      return new Response(
        JSON.stringify({ error: "Auth restored but database update failed: " + restoreErr.message }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    console.log(`Tutor ${tutor.full_name} (${tutorId}) restored by admin ${callerUser.id}`);

    return new Response(
      JSON.stringify({ success: true, tutorId, password: newPassword, email: tutor.email, name: tutor.full_name }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (err) {
    console.error("restore-tutor unhandled error:", err);
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
