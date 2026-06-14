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
    const { tutorId, password } = await req.json();

    if (!tutorId || !password) {
      return new Response(
        JSON.stringify({ error: "Missing tutorId or password" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // 1. Update the password in Supabase Auth
    const { error: authErr } = await supabaseAdmin.auth.admin.updateUserById(tutorId, { password });

    if (authErr) {
      return new Response(
        JSON.stringify({ error: "Auth update failed: " + authErr.message }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2. Store the new plaintext password in staff_roles so admin can retrieve it later
    const { error: dbErr } = await supabaseAdmin
      .from("staff_roles")
      .update({ last_password: password })
      .eq("id", tutorId);

    if (dbErr) {
      console.error("staff_roles update error:", dbErr);
      // Non-fatal — auth was already updated, just log the warning
    }

    return new Response(
      JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (err) {
    console.error("reset-tutor-password unhandled error:", err);
    return new Response(
      JSON.stringify({ error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
