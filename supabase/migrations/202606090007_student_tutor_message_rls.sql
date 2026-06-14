-- Allow authenticated users (students, parents) to insert messages into a
-- staff member's notification inbox. Existing select/update/delete policies
-- already restrict each staff member to only their own rows, so this insert
-- policy does not expose any notification data to non-owners.
create policy "staff_notifications: authenticated insert"
  on public.staff_notifications for insert
  to authenticated
  with check (true);
