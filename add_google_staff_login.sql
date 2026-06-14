-- ============================================================
-- Google login support for tutor/admin staff accounts
-- Run in Supabase SQL Editor before enabling the Google provider.
--
-- Existing generated staff email/password accounts keep working.
-- Google auth users are linked to staff_roles by approved staff email.
-- ============================================================

ALTER TABLE public.staff_roles
  ADD COLUMN IF NOT EXISTS google_auth_user_id uuid UNIQUE;

CREATE INDEX IF NOT EXISTS staff_roles_lower_email_idx
  ON public.staff_roles (lower(email));

-- Staff helper functions now recognise either the original password auth id
-- stored in staff_roles.id, or a linked Google auth id.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_roles
    WHERE (id = auth.uid() OR google_auth_user_id = auth.uid())
      AND role = 'admin'
      AND status = 'active'
  )
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_roles
    WHERE (id = auth.uid() OR google_auth_user_id = auth.uid())
      AND role IN ('admin', 'teacher')
      AND status = 'active'
  )
$$;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- Called immediately after Google OAuth. It only links the current auth user
-- to an existing staff row with the same approved email address.
CREATE OR REPLACE FUNCTION public.resolve_staff_google_login(p_email text)
RETURNS TABLE (
  id uuid,
  role text,
  status text,
  full_name text,
  email text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  staff_row public.staff_roles%ROWTYPE;
  cleaned_email text := lower(trim(p_email));
BEGIN
  IF auth.uid() IS NULL OR cleaned_email IS NULL OR cleaned_email = '' THEN
    RETURN;
  END IF;

  SELECT *
  INTO staff_row
  FROM public.staff_roles
  WHERE lower(staff_roles.email) = cleaned_email
    AND staff_roles.role IN ('admin', 'teacher')
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF staff_row.google_auth_user_id IS NOT NULL
     AND staff_row.google_auth_user_id <> auth.uid() THEN
    RETURN;
  END IF;

  IF staff_row.status = 'active' THEN
    UPDATE public.staff_roles
    SET google_auth_user_id = auth.uid(),
        email = cleaned_email
    WHERE staff_roles.id = staff_row.id
    RETURNING * INTO staff_row;
  END IF;

  RETURN QUERY
    SELECT
      staff_row.id,
      staff_row.role::text,
      staff_row.status::text,
      staff_row.full_name::text,
      staff_row.email::text;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_staff_google_login(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_staff_google_login(text) TO authenticated;

DROP POLICY IF EXISTS "staff_roles: self update" ON public.staff_roles;
CREATE POLICY "staff_roles: self update"
  ON public.staff_roles FOR UPDATE
  USING (id = auth.uid() OR google_auth_user_id = auth.uid())
  WITH CHECK (id = auth.uid() OR google_auth_user_id = auth.uid());
