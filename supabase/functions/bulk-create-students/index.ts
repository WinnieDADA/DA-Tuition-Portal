import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    const { students } = await req.json()
    const results = { successful: 0, failed: [], errors: [] }

    for (const student of students) {
      try {
        const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
          email: student.email,
          password: student.password,
          email_confirm: true 
        })

        if (authError) throw authError;

        const { error: profileError } = await supabaseAdmin.from('profiles').insert({
          id: authData.user.id,
          student_id: student.student_id,
          full_name: student.full_name,
          school: student.school,
          year_group: student.year_group,
          session_time: student.session_time
        })

        if (profileError) throw profileError;

        results.successful++;
      } catch (err) {
        results.failed.push(student.full_name);
        results.errors.push(err.message);
      }
    }

    return new Response(
      JSON.stringify(results),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 200 }
    )

  } catch (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 400,
    })
  }
})