-- Only for the new disposable schema created by validate.mjs.
-- Each case contains one statement. The runner checks the exact MySQL error
-- number for each rejection and rolls back all fixtures in a finally block.

-- ok Synthetic users with unusable hash markers
INSERT INTO users (id, display_name, email, password_hash, role) VALUES
    (1, 'Reporter', 'reporter@example.invalid', 'invalid-hash', 'REPORTER'),
    (2, 'First operator', 'first@example.invalid', 'invalid-hash', 'OPERATOR'),
    (3, 'Next operator', 'next@example.invalid', 'invalid-hash', 'OPERATOR');

-- 1062 Duplicate login
INSERT INTO users (display_name, email, password_hash, role)
VALUES ('Duplicate', 'reporter@example.invalid', 'invalid-hash', 'REPORTER');

-- 1265 Unknown role
INSERT INTO users (display_name, email, password_hash, role)
VALUES ('Unknown', 'unknown@example.invalid', 'invalid-hash', 'OTHER');

-- 3819 Blank display name
UPDATE users SET display_name = CHAR(9) WHERE id = 1;

-- 3819 Blank email
UPDATE users SET email = ' ' WHERE id = 1;

-- 3819 Blank hash
UPDATE users SET password_hash = ' ' WHERE id = 1;

-- ok Ticket at minimum field lengths
INSERT INTO tickets (id, reporter_id, title, asset_code, description)
VALUES (1, 1, 'Fan', 'A', '0123456789');

-- ok Ticket at maximum field lengths
INSERT INTO tickets (reporter_id, title, asset_code, description)
VALUES (1, REPEAT('x', 150), REPEAT('a', 100), REPEAT('d', 2000));

-- 1452 Missing reporter
INSERT INTO tickets (reporter_id, title, asset_code, description)
VALUES (99, 'Fan', 'A', 'Broken fan');

-- 1452 Missing operator
UPDATE tickets SET assignee_id = 99 WHERE id = 1;

-- 1265 Invalid ticket status
UPDATE tickets SET status = 'CLOSED' WHERE id = 1;

-- 3819 Unassigned work in progress
UPDATE tickets SET status = 'IN_PROGRESS' WHERE id = 1;

-- 3819 Unassigned resolution
UPDATE tickets SET status = 'RESOLVED' WHERE id = 1;

-- 3819 Short title
UPDATE tickets SET title = 'AB' WHERE id = 1;

-- 1406 Long title
UPDATE tickets SET title = REPEAT('x', 151) WHERE id = 1;

-- 3819 Whitespace title
UPDATE tickets SET title = CHAR(9, 10, 32) WHERE id = 1;

-- 3819 Empty asset
UPDATE tickets SET asset_code = '' WHERE id = 1;

-- 1406 Long asset
UPDATE tickets SET asset_code = REPEAT('x', 101) WHERE id = 1;

-- 3819 Whitespace asset
UPDATE tickets SET asset_code = CHAR(9) WHERE id = 1;

-- 3819 Short description
UPDATE tickets SET description = '123456789' WHERE id = 1;

-- 1406 Long description
UPDATE tickets SET description = REPEAT('x', 2001) WHERE id = 1;

-- 3819 Whitespace description
UPDATE tickets SET description = SPACE(10) WHERE id = 1;

-- ok Creation
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_status)
VALUES (1, 1, 'CREATED', 'PENDING');

-- ok Assigned pending ticket
UPDATE tickets SET assignee_id = 2 WHERE id = 1;

-- ok First assignment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_assignee_id)
VALUES (1, 2, 'ASSIGNED', 2);

-- ok Assigned active ticket
UPDATE tickets SET status = 'IN_PROGRESS' WHERE id = 1;

-- ok Start with one character
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, comment_text)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', 'A');

-- ok Reassign active ticket
UPDATE tickets SET assignee_id = 3 WHERE id = 1;

-- ok Preserve both assignees
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_assignee_id, new_assignee_id)
VALUES (1, 2, 'REASSIGNED', 2, 3);

-- ok Resolved ticket with final assignee
UPDATE tickets SET status = 'RESOLVED' WHERE id = 1;

-- ok Resolve with minimum diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis)
VALUES (1, 3, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED', 'Fixed');

-- ok Standalone comment boundaries with tied timestamps
INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text, occurred_at)
VALUES (1, 1, 'COMMENTED', 'A', UTC_TIMESTAMP(6)),
       (1, 3, 'COMMENTED', REPEAT('x', 1000), UTC_TIMESTAMP(6));

-- ok Independent valid status event shapes
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, comment_text, diagnosis)
VALUES (2, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', NULL, NULL),
       (2, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', REPEAT('x', 1000), NULL),
       (2, 2, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED', NULL, REPEAT('x', 2000));

-- 1452 Orphan history
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_status)
VALUES (99, 1, 'CREATED', 'PENDING');

-- 1452 Unknown actor
INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text)
VALUES (1, 99, 'COMMENTED', 'Note');

-- 1452 Unknown former assignee
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_assignee_id, new_assignee_id)
VALUES (1, 2, 'REASSIGNED', 99, 3);

-- 1452 Unknown new assignee
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_assignee_id)
VALUES (1, 2, 'ASSIGNED', 99);

-- 1265 Unknown event
INSERT INTO ticket_history (ticket_id, actor_id, event_type)
VALUES (1, 1, 'DELETED');

-- 3819 Creation missing status
INSERT INTO ticket_history (ticket_id, actor_id, event_type)
VALUES (1, 1, 'CREATED');

-- 3819 Creation with assignment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_status, new_assignee_id)
VALUES (1, 1, 'CREATED', 'PENDING', 2);

-- 3819 Missing first assignee
INSERT INTO ticket_history (ticket_id, actor_id, event_type)
VALUES (1, 2, 'ASSIGNED');

-- 3819 Assignment with status
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_assignee_id, new_status)
VALUES (1, 2, 'ASSIGNED', 2, 'PENDING');

-- 3819 No change of assignee
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_assignee_id, new_assignee_id)
VALUES (1, 2, 'REASSIGNED', 2, 2);

-- 3819 Missing former assignee
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_assignee_id)
VALUES (1, 2, 'REASSIGNED', 3);

-- 3819 Comment missing text
INSERT INTO ticket_history (ticket_id, actor_id, event_type)
VALUES (1, 1, 'COMMENTED');

-- 3819 Comment with diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text, diagnosis)
VALUES (1, 1, 'COMMENTED', 'Note', 'Fixed');

-- 3819 Empty comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text)
VALUES (1, 1, 'COMMENTED', '');

-- 3819 Blank comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text)
VALUES (1, 1, 'COMMENTED', CHAR(9, 10));

-- 1406 Long comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text)
VALUES (1, 1, 'COMMENTED', REPEAT('x', 1001));

-- 3819 Null source status
INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_status)
VALUES (1, 2, 'STATUS_CHANGED', 'IN_PROGRESS');

-- 3819 Null target status
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING');

-- 3819 Missing both statuses
INSERT INTO ticket_history (ticket_id, actor_id, event_type)
VALUES (1, 2, 'STATUS_CHANGED');

-- 3819 Skipped status
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'RESOLVED', 'Fixed');

-- 3819 Reopened ticket
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status)
VALUES (1, 2, 'STATUS_CHANGED', 'RESOLVED', 'IN_PROGRESS');

-- 3819 Repeated status
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status)
VALUES (1, 2, 'STATUS_CHANGED', 'IN_PROGRESS', 'IN_PROGRESS');

-- 3819 Start with new assignment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, new_assignee_id)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', 3);

-- 3819 Start with diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', 'Fixed');

-- 3819 Empty start comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, comment_text)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', '');

-- 3819 Blank start comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, comment_text)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', CHAR(9));

-- 1406 Long start comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, comment_text)
VALUES (1, 2, 'STATUS_CHANGED', 'PENDING', 'IN_PROGRESS', REPEAT('x', 1001));

-- 3819 Resolution without diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status)
VALUES (1, 3, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED');

-- 3819 Resolution with unrelated comment
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis, comment_text)
VALUES (1, 3, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED', 'Fixed', 'Note');

-- 3819 Short diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis)
VALUES (1, 3, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED', 'Four');

-- 3819 Blank diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis)
VALUES (1, 3, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED', SPACE(5));

-- 1406 Long diagnosis
INSERT INTO ticket_history (ticket_id, actor_id, event_type, previous_status, new_status, diagnosis)
VALUES (1, 3, 'STATUS_CHANGED', 'IN_PROGRESS', 'RESOLVED', REPEAT('x', 2001));

-- 1451 Ticket deletion blocked by history
DELETE FROM tickets WHERE id = 1;

-- 1451 Former assignee deletion blocked by history
DELETE FROM users WHERE id = 2;
