-- Synthetic principals only. Loaded by validate-procedures.mjs into a new schema.
INSERT INTO users (id, display_name, email, password_hash, role) VALUES
    (1, 'Owner', 'owner@example.invalid', 'invalid-hash', 'REPORTER'),
    (2, 'Other reporter', 'other@example.invalid', 'invalid-hash', 'REPORTER'),
    (3, 'First operator', 'first@example.invalid', 'invalid-hash', 'OPERATOR'),
    (4, 'Second operator', 'second@example.invalid', 'invalid-hash', 'OPERATOR');
