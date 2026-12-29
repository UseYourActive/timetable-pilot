-- New tries of a failed export (ticket #541). tries: how often a reader has tried the event so far;
-- next_try_at: when it is due again, empty before the first try and when no further try follows.
-- state has a third value: GIVEN_UP once the highest number of tries has failed, never claimed again.
ALTER TABLE outbox_event
    ADD COLUMN tries INTEGER NOT NULL DEFAULT 0;
ALTER TABLE outbox_event
    ADD COLUMN next_try_at TIMESTAMP WITH TIME ZONE;
