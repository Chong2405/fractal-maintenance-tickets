-- Read each ticket's events in occurred_at ASC, id ASC order.
CREATE TABLE ticket_history (
    id BIGINT NOT NULL AUTO_INCREMENT,
    ticket_id INT NOT NULL,
    actor_id INT NOT NULL,
    event_type ENUM('CREATED', 'ASSIGNED', 'REASSIGNED', 'STATUS_CHANGED', 'COMMENTED') NOT NULL,
    previous_status ENUM('PENDING', 'IN_PROGRESS', 'RESOLVED') NULL,
    new_status ENUM('PENDING', 'IN_PROGRESS', 'RESOLVED') NULL,
    previous_assignee_id INT NULL,
    new_assignee_id INT NULL,
    comment_text VARCHAR(1000) NULL,
    diagnosis VARCHAR(2000) NULL,
    occurred_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),

    PRIMARY KEY (id),
    KEY idx_history_ticket_order (ticket_id, occurred_at, id),
    KEY idx_history_actor (actor_id),
    KEY idx_history_previous_assignee (previous_assignee_id),
    KEY idx_history_new_assignee (new_assignee_id),

    CONSTRAINT fk_history_ticket FOREIGN KEY (ticket_id)
        REFERENCES tickets (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_history_actor FOREIGN KEY (actor_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_history_previous_assignee FOREIGN KEY (previous_assignee_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_history_new_assignee FOREIGN KEY (new_assignee_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,

    CONSTRAINT chk_history_comment CHECK (
        comment_text IS NULL OR (
            CHAR_LENGTH(comment_text) BETWEEN 1 AND 1000
            AND REGEXP_LIKE(comment_text, '[^[:space:]]')
        )
    ),
    CONSTRAINT chk_history_diagnosis CHECK (
        diagnosis IS NULL OR (
            CHAR_LENGTH(diagnosis) BETWEEN 5 AND 2000
            AND REGEXP_LIKE(diagnosis, '[^[:space:]]')
        )
    ),

    -- IS TRUE also rejects UNKNOWN when a required status is missing.
    CONSTRAINT chk_history_payload CHECK ((
        CASE event_type
            WHEN 'CREATED' THEN
                previous_status IS NULL AND new_status = 'PENDING'
                AND previous_assignee_id IS NULL AND new_assignee_id IS NULL
                AND comment_text IS NULL AND diagnosis IS NULL
            WHEN 'ASSIGNED' THEN
                previous_status IS NULL AND new_status IS NULL
                AND previous_assignee_id IS NULL AND new_assignee_id IS NOT NULL
                AND comment_text IS NULL AND diagnosis IS NULL
            WHEN 'REASSIGNED' THEN
                previous_status IS NULL AND new_status IS NULL
                AND previous_assignee_id IS NOT NULL AND new_assignee_id IS NOT NULL
                AND previous_assignee_id <> new_assignee_id
                AND comment_text IS NULL AND diagnosis IS NULL
            WHEN 'STATUS_CHANGED' THEN
                previous_assignee_id IS NULL AND new_assignee_id IS NULL
                AND (
                    (previous_status = 'PENDING' AND new_status = 'IN_PROGRESS'
                        AND diagnosis IS NULL)
                    OR
                    (previous_status = 'IN_PROGRESS' AND new_status = 'RESOLVED'
                        AND diagnosis IS NOT NULL AND comment_text IS NULL)
                )
            WHEN 'COMMENTED' THEN
                previous_status IS NULL AND new_status IS NULL
                AND previous_assignee_id IS NULL AND new_assignee_id IS NULL
                AND comment_text IS NOT NULL AND diagnosis IS NULL
            ELSE FALSE
        END
    ) IS TRUE)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
