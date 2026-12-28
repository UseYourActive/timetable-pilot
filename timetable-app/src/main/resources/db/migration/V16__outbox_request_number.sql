-- The request number (ticket #314) of the run an outbox event announces: the export service logs its
-- work under the same number, so one search in Grafana shows the lines of both services. Empty for
-- events written before.
ALTER TABLE outbox_event
    ADD COLUMN request_id VARCHAR(64);
