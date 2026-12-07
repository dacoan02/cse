-- 007: programator în baza de date (pg_cron). Rulează în fiecare minut remindere pentru ședințe
-- și deschiderea/închiderea automată a voturilor, fără apeluri externe către /api/cron.
-- Notă: rulează doar pe Supabase (nu și în testele PGlite).
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'cse-scheduled-jobs';
select cron.schedule('cse-scheduled-jobs', '* * * * *', 'select public.run_scheduled_jobs()');
