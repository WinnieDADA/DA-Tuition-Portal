-- Replaces dispatch_push with hardcoded credentials.
-- This matches the pattern Supabase uses internally for database webhooks.

create or replace function public.dispatch_push(
  p_auth_user_id  uuid,
  p_title         text,
  p_body          text,
  p_url           text default '/'
) returns void
language plpgsql
security definer
as $$
begin
  perform net.http_post(
    url     := 'https://zgdzuaxbmxmeiujrrfve.supabase.co/functions/v1/send-push',
    headers := jsonb_build_object(
                 'Content-Type',  'application/json',
                 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpnZHp1YXhibXhtZWl1anJyZnZlIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3NTM3NjgxMiwiZXhwIjoyMDkwOTUyODEyfQ.TJ973NIphW7-dmC62Y0GfoM88VEN57J1yX0eUwjIp0w'
               ),
    body    := jsonb_build_object(
                 'auth_user_id', p_auth_user_id,
                 'title',        p_title,
                 'body',         p_body,
                 'url',          p_url
               )::text
  );
exception
  when others then null;
end;
$$;
