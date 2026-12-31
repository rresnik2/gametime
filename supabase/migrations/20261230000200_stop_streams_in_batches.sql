-- Ask `stop-streams` to stop channels 20 at a time (follow-up to 20261221000300, decision 028).
--
-- The function answers 400 to a request with more than 20 channels and stops none of them
-- (MAX_CHANNELS in supabase/functions/stop-streams/handler.ts). `run_stream_housekeeping` sent every
-- channel in one request, so with 21 streams in their stop window at once nobody was cut off, and
-- each run's repeat failed the same way until the window was over.
--
-- Now each request carries at most 20. Returns the last pg_net request id, or null when nothing
-- was sent, so callers still only check for null. Several requests at once can pass IVS's 5
-- StopStream calls a second; a throttled channel is asked for again by the next run, a minute later.
-- Grants carry over (create or replace).

create or replace function private.request_channel_stop(arns text[])
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Keep at or under MAX_CHANNELS in the function.
  BATCH_SIZE constant integer := 20;
  base_url text;
  secret text;
  request_id bigint;
begin
  if coalesce(cardinality(arns), 0) = 0 then
    return null;
  end if;

  select ds.decrypted_secret into base_url from vault.decrypted_secrets ds where ds.name = 'project_url';
  select ds.decrypted_secret into secret from vault.decrypted_secrets ds where ds.name = 'stream_housekeeping_secret';
  if base_url is null or secret is null then
    return null;
  end if;

  for i in 1..cardinality(arns) by BATCH_SIZE loop
    request_id := net.http_post(
      url := rtrim(base_url, '/') || '/functions/v1/stop-streams',
      body := jsonb_build_object('channel_arns', to_jsonb(arns[i:i + BATCH_SIZE - 1])),
      headers := jsonb_build_object(
        'content-type', 'application/json',
        'x-gametime-housekeeping-secret', secret
      ),
      timeout_milliseconds := 10000
    );
  end loop;
  return request_id;
end;
$$;
