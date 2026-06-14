import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

function randomPassword() {
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const upper = "ABCDEFGHJKMNPQRSTUVWXYZ";
  const digits = "23456789";
  const pick = (s: string, n: number) =>
    Array.from({ length: n }, () => s[Math.floor(Math.random() * s.length)]).join("");
  return pick(lower, 4) + pick(upper, 2) + pick(digits, 3);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  try {
    const { email, student_id, action } = await req.json();
    if (!student_id) return json({ error: "student_id is required" });

    const sb = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // ── Reset password for existing parent ───────────────────────────────────
    if (action === "reset") {
      const { data: existing } = await sb
        .from("parent_profiles")
        .select("id, email")
        .eq("student_id", student_id)
        .maybeSingle();

      if (!existing) return json({ error: "No parent account found for this student." });

      const newPwd = randomPassword();
      const { error } = await sb.auth.admin.updateUserById(existing.id, { password: newPwd });
      if (error) return json({ error: error.message });

      return json({ email: existing.email, password: newPwd, action: "reset" });
    }

    // ── Create new parent account ────────────────────────────────────────────
    if (!email) return json({ error: "email is required" });

    // Check if parent already exists for this student
    const { data: existing } = await sb
      .from("parent_profiles")
      .select("id")
      .eq("student_id", student_id)
      .maybeSingle();
    if (existing) return json({ error: "A parent account already exists for this student. Use Reset to generate a new password." });

    const password = randomPassword();

    const { data: userData, error: userErr } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (userErr) return json({ error: userErr.message });

    const { error: insertErr } = await sb
      .from("parent_profiles")
      .insert({ id: userData.user.id, student_id, email });

    if (insertErr) {
      await sb.auth.admin.deleteUser(userData.user.id);
      return json({ error: insertErr.message });
    }

    return json({ email, password, action: "created" });
  } catch (err) {
    return json({ error: String(err) });
  }
});
