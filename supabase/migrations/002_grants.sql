-- Run this in Supabase SQL Editor to grant API roles access to public tables & RPC functions.
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on function public.match_document_chunks(vector, text, int, float) to authenticated, service_role;
grant execute on function public.match_agent_memories(vector, text, int) to authenticated, service_role;
