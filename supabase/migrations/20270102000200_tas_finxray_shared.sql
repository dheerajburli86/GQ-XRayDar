-- One person may have two XRayDar accounts (in-house and personal) with one phone number: both show the same FinXray alerts.
alter table tas_finxray_user drop constraint if exists tas_finxray_user_finxray_user_id_key;
drop index if exists tas_finxray_user_finxray_user_id_key;
create index if not exists tas_finxray_user_fid on tas_finxray_user (finxray_user_id);
