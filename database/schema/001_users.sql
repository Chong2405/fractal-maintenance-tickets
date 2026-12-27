-- Install in an empty, selected database. Use strict SQL mode for all writes.
CREATE TABLE users (
    id INT NOT NULL AUTO_INCREMENT,
    display_name VARCHAR(120) NOT NULL,
    email VARCHAR(254) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('REPORTER', 'OPERATOR') NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6)),

    PRIMARY KEY (id),
    UNIQUE KEY uq_users_email (email),
    CONSTRAINT chk_users_name CHECK (REGEXP_LIKE(display_name, '[^[:space:]]')),
    CONSTRAINT chk_users_email CHECK (REGEXP_LIKE(email, '[^[:space:]]')),
    CONSTRAINT chk_users_password_hash CHECK (REGEXP_LIKE(password_hash, '[^[:space:]]')),
    CONSTRAINT chk_users_role CHECK (role <> '')
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_0900_ai_ci;
