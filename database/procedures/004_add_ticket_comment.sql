-- Install under strict SQL mode. CALL on a connection with no active transaction.
DELIMITER $$
CREATE PROCEDURE sp_add_ticket_comment(
    IN p_actor_id INT,
    IN p_ticket_id INT,
    IN p_comment LONGTEXT CHARACTER SET utf8mb4
)
MODIFIES SQL DATA
BEGIN
    DECLARE v_role VARCHAR(8);
    DECLARE v_reporter_id INT;
    DECLARE v_history_id BIGINT;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;
    SELECT role INTO v_role FROM users WHERE id = p_actor_id AND id > 0 FOR SHARE;
    IF v_role IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'ACTOR_NOT_FOUND';
    END IF;

    SELECT reporter_id INTO v_reporter_id
    FROM tickets WHERE id = p_ticket_id AND id > 0 FOR UPDATE;
    IF v_reporter_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51003, MESSAGE_TEXT = 'TICKET_NOT_FOUND';
    ELSEIF v_role = 'REPORTER' AND v_reporter_id <> p_actor_id THEN
        -- Both missing and inaccessible tickets map to the same public 404.
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51004, MESSAGE_TEXT = 'TICKET_INACCESSIBLE';
    END IF;

    IF p_comment IS NULL OR CHAR_LENGTH(p_comment) NOT BETWEEN 1 AND 1000
        OR NOT REGEXP_LIKE(p_comment, '[^[:space:]]') THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51010, MESSAGE_TEXT = 'INVALID_INPUT';
    END IF;

    INSERT INTO ticket_history (ticket_id, actor_id, event_type, comment_text)
    VALUES (p_ticket_id, p_actor_id, 'COMMENTED', p_comment);
    SET v_history_id = LAST_INSERT_ID();

    COMMIT;
    SELECT CAST(v_history_id AS CHAR) AS history_id;
END$$
DELIMITER ;
