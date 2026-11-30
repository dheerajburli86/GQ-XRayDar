-- "Send to Telegram": a person's chat with the XRayDar share bot (@GQXRAYDAR_bot), separate from the GQ agent's link.
alter table tas_user add column if not exists share_chat_id text;
alter table tas_user add column if not exists share_user_id text;
alter table tas_user add column if not exists share_name text;
