-- The trace (ticket #315) of the run an outbox event announces, as a W3C traceparent
-- (00-<trace id>-<span id>-<flags>): the export service continues it, so one trace shows the
-- planning, the event and the export. Empty while tracing is off and for events written before.
ALTER TABLE outbox_event
    ADD COLUMN trace_parent VARCHAR(55);
