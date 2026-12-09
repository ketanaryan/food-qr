-- Run this in your Supabase SQL Editor to enable self-service Owner credentials update
CREATE TABLE IF NOT EXISTS public.hotel_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Allow backend and owner portal to read and update settings
ALTER TABLE public.hotel_settings ENABLE ROW LEVEL SECURITY;

-- (No default owner credentials are inserted: the owner logs in with OWNER_EMAIL / OWNER_PASSWORD from the server env.)
