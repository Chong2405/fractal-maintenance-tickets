-- Install under strict SQL mode. CALL on a connection with no active transaction.
DELIMITER $$
CREATE PROCEDURE sp_create_ticket(
    IN p_actor_id INT,
    IN p_title LONGTEXT CHARACTER SET utf8mb4,
    IN p_asset_code LONGTEXT CHARACTER SET utf8mb4,
    IN p_description LONGTEXT CHARACTER SET utf8mb4
)
MODIFIES SQL DATA
BEGIN
    DECLARE v_role VARCHAR(8);
    DECLARE v_ticket_id INT;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;
    SELECT role INTO v_role FROM users WHERE id = p_actor_id AND id > 0 FOR SHARE;
    IF v_role IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'ACTOR_NOT_FOUND';
    ELSEIF v_role <> 'REPORTER' THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51002, MESSAGE_TEXT = 'FORBIDDEN_ROLE';
    END IF;

    IF p_title IS NULL OR CHAR_LENGTH(p_title) NOT BETWEEN 3 AND 150
        OR NOT REGEXP_LIKE(p_title, '[^[:space:]]')
        OR p_asset_code IS NULL OR CHAR_LENGTH(p_asset_code) NOT BETWEEN 1 AND 100
        OR NOT REGEXP_LIKE(p_asset_code, '[^[:space:]]')
        OR p_description IS NULL OR CHAR_LENGTH(p_description) NOT BETWEEN 10 AND 2000
        OR NOT REGEXP_LIKE(p_description, '[^[:space:]]') THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51010, MESSAGE_TEXT = 'INVALID_INPUT';
    END IF;

    -- The schema supplies PENDING, NULL assignee and UTC microseconds.
    INSERT INTO tickets (reporter_id, title, asset_code, description)
    VALUES (p_actor_id, p_title, p_asset_code, p_description);
    SET v_ticket_id = LAST_INSERT_ID();

    INSERT INTO ticket_history (ticket_id, actor_id, event_type, new_status)
    VALUES (v_ticket_id, p_actor_id, 'CREATED', 'PENDING');

    COMMIT;
    SELECT v_ticket_id AS ticket_id;
END$$
DELIMITER ;
