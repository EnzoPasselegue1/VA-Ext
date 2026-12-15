-- VA Tracker: messages kept 12 months (run once, after messages.sql).
--
-- Every night at 4:00 (UTC), the messages older than a year are deleted, so the database stays
-- small whatever the number of users. A series added to "À voir" from a recommendation stays:
-- the list is on the device.

create extension if not exists pg_cron;

-- To find the old ones without reading them all
create index if not exists messages_created on public.messages (created_at);

select cron.schedule(
  'va-delete-old-messages',
  '0 4 * * *',
  $$delete from public.messages where created_at < now() - interval '12 months'$$
);
