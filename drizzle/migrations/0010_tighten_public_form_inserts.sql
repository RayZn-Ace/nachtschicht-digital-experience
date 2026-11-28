DROP POLICY IF EXISTS "Anyone can submit lost and found" ON public.lost_and_found;
CREATE POLICY "Anyone can submit lost and found" ON public.lost_and_found FOR INSERT TO anon, authenticated
WITH CHECK (status = 'open' AND admin_notes IS NULL AND length(coalesce(first_name,'')) BETWEEN 1 AND 100 AND length(coalesce(description,'')) BETWEEN 1 AND 5000 AND (email IS NULL OR (length(email) <= 255 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')));

DROP POLICY IF EXISTS "Anyone can insert tracking events" ON public.tracking_events;
CREATE POLICY "Anyone can insert tracking events" ON public.tracking_events FOR INSERT TO anon, authenticated
WITH CHECK (length(coalesce(event_name,'')) BETWEEN 1 AND 100 AND length(coalesce(event_id,'')) <= 200 AND pg_column_size(payload) <= 16384 AND pg_column_size(platforms) <= 2048 AND (user_id IS NULL OR user_id = auth.uid()));

DROP POLICY IF EXISTS "Anyone can submit reservation" ON public.reservations;
CREATE POLICY "Anyone can submit reservation" ON public.reservations FOR INSERT TO anon, authenticated
WITH CHECK (status = 'pending' AND length(coalesce(name,'')) BETWEEN 1 AND 200 AND length(coalesce(email,'')) <= 255 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND guest_count BETWEEN 1 AND 100 AND length(coalesce(message,'')) <= 5000);

DROP POLICY IF EXISTS "Anyone can subscribe to newsletter" ON public.newsletter_subscribers;
CREATE POLICY "Anyone can subscribe to newsletter" ON public.newsletter_subscribers FOR INSERT TO anon, authenticated
WITH CHECK (is_active = true AND length(email) <= 255 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(coalesce(name,'')) <= 200);

DROP POLICY IF EXISTS "Anyone can submit application" ON public.job_applications;
CREATE POLICY "Anyone can submit application" ON public.job_applications FOR INSERT TO anon, authenticated
WITH CHECK (status = 'neu' AND admin_notes IS NULL AND length(coalesce(first_name,'')) BETWEEN 1 AND 100 AND length(coalesce(last_name,'')) BETWEEN 1 AND 100 AND length(email) <= 255 AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND (age IS NULL OR age BETWEEN 14 AND 99) AND length(coalesce(message,'')) <= 5000);

DROP POLICY IF EXISTS "Anyone can submit u18 form" ON public.u18_forms;
CREATE POLICY "Anyone can submit u18 form" ON public.u18_forms FOR INSERT TO anon, authenticated
WITH CHECK (event_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.events e WHERE e.id = event_id) AND length(coalesce(parent_name,'')) BETWEEN 1 AND 200 AND length(coalesce(minor_name,'')) BETWEEN 1 AND 200 AND length(coalesce(email,'')) <= 255 AND (email IS NULL OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

DROP POLICY IF EXISTS "Anyone can upload applicant photos" ON storage.objects;
CREATE POLICY "Anyone can upload applicant photos" ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = 'applicants' AND array_length(storage.foldername(name),1) = 1 AND lower(storage.extension(name)) IN ('jpg','jpeg','png','webp','heic','gif') AND owner IS NOT DISTINCT FROM auth.uid());