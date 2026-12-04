-- Preserve the existing welcome/connection MP4s and add an independent Cloud API tutorial.
ALTER TABLE public.sales_onboarding_settings
  ADD COLUMN IF NOT EXISTS cloud_api_video_url text,
  ADD COLUMN IF NOT EXISTS cloud_api_storage_path text,
  ADD COLUMN IF NOT EXISTS cloud_api_file_name text,
  ADD COLUMN IF NOT EXISTS cloud_api_file_size bigint,
  ADD COLUMN IF NOT EXISTS cloud_api_updated_at timestamptz;
ALTER TABLE public.sales_video_transcodes
  DROP CONSTRAINT IF EXISTS sales_video_transcodes_video_key_check;
ALTER TABLE public.sales_video_transcodes
  ADD CONSTRAINT sales_video_transcodes_video_key_check
  CHECK (video_key IN ('home', 'onboarding_welcome', 'onboarding_connection', 'onboarding_cloud_api'));
NOTIFY pgrst, 'reload schema';
