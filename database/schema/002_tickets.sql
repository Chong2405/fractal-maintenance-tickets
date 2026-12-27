-- Foreign keys verify identity. The write path must also verify roles and ownership.
CREATE TABLE tickets (
    id INT NOT NULL AUTO_INCREMENT,
    reporter_id INT NOT NULL,
    assignee_id INT NULL DEFAULT NULL,
    title VARCHAR(150) NOT NULL,
    asset_code VARCHAR(100) NOT NULL,
    description VARCHAR(2000) NOT NULL,
    status ENUM('PENDING', 'IN_PROGRESS', 'RESOLVED') NOT NULL DEFAULT 'PENDING',
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),

    PRIMARY KEY (id),
    KEY idx_tickets_reporter_created (reporter_id, created_at),
    KEY idx_tickets_assignee_created (assignee_id, created_at),
    KEY idx_tickets_status_created (status, created_at),
    KEY idx_tickets_created (created_at),

    CONSTRAINT fk_tickets_reporter FOREIGN KEY (reporter_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_tickets_assignee FOREIGN KEY (assignee_id)
        REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT,

    CONSTRAINT chk_tickets_title CHECK (
        CHAR_LENGTH(title) BETWEEN 3 AND 150 AND REGEXP_LIKE(title, '[^[:space:]]')
    ),
    CONSTRAINT chk_tickets_asset CHECK (
        CHAR_LENGTH(asset_code) BETWEEN 1 AND 100 AND REGEXP_LIKE(asset_code, '[^[:space:]]')
    ),
    CONSTRAINT chk_tickets_description CHECK (
        CHAR_LENGTH(description) BETWEEN 10 AND 2000 AND REGEXP_LIKE(description, '[^[:space:]]')
    ),
    CONSTRAINT chk_tickets_status CHECK (status <> ''),
    CONSTRAINT chk_tickets_assignee CHECK (status = 'PENDING' OR assignee_id IS NOT NULL)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
