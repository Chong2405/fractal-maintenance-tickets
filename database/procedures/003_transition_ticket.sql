-- Install under strict SQL mode. CALL on a connection with no active transaction.
DELIMITER $$
CREATE PROCEDURE sp_transition_ticket(
    IN p_actor_id INT,
    IN p_ticket_id INT,
    IN p_target_status LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin,
    IN p_comment LONGTEXT CHARACTER SET utf8mb4,
    IN p_diagnosis LONGTEXT CHARACTER SET utf8mb4
)
MODIFIES SQL DATA
BEGIN
    DECLARE v_role VARCHAR(8);
    DECLARE v_status VARCHAR(11);
    DECLARE v_assignee_id INT;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;
    SELECT role INTO v_role FROM users WHERE id = p_actor_id AND id > 0 FOR SHARE;
    IF v_role IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51001, MESSAGE_TEXT = 'ACTOR_NOT_FOUND';
    ELSEIF v_role <> 'OPERATOR' THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51002, MESSAGE_TEXT = 'FORBIDDEN_ROLE';
    END IF;

    SELECT status, assignee_id INTO v_status, v_assignee_id
    FROM tickets WHERE id = p_ticket_id AND id > 0 FOR UPDATE;
    IF v_status IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51003, MESSAGE_TEXT = 'TICKET_NOT_FOUND';
    END IF;

    -- Compare the exact API enum spelling. SQL NULL denotes an omitted field.
    IF p_target_status = 'IN_PROGRESS' THEN
        IF p_diagnosis IS NOT NULL OR (p_comment IS NOT NULL AND (
            CHAR_LENGTH(p_comment) NOT BETWEEN 1 AND 1000
            OR NOT REGEXP_LIKE(p_comment, '[^[:space:]]')
        )) THEN
            SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51010, MESSAGE_TEXT = 'INVALID_INPUT';
        END IF;
    ELSEIF p_target_status = 'RESOLVED' THEN
        IF p_comment IS NOT NULL THEN
            SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51010, MESSAGE_TEXT = 'INVALID_INPUT';
        ELSEIF p_diagnosis IS NULL OR CHAR_LENGTH(p_diagnosis) NOT BETWEEN 5 AND 2000
            OR NOT REGEXP_LIKE(p_diagnosis, '[^[:space:]]') THEN
            SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51011, MESSAGE_TEXT = 'INVALID_DIAGNOSIS';
        END IF;
    ELSE
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51010, MESSAGE_TEXT = 'INVALID_INPUT';
    END IF;

    IF v_assignee_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51007, MESSAGE_TEXT = 'TICKET_UNASSIGNED';
    ELSEIF v_assignee_id <> p_actor_id THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51008, MESSAGE_TEXT = 'NOT_CURRENT_ASSIGNEE';
    ELSEIF v_status = 'RESOLVED' THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51006, MESSAGE_TEXT = 'TICKET_RESOLVED';
    ELSEIF NOT (
        (v_status = 'PENDING' AND p_target_status = 'IN_PROGRESS')
        OR (v_status = 'IN_PROGRESS' AND p_target_status = 'RESOLVED')
    ) THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51009, MESSAGE_TEXT = 'INVALID_TRANSITION';
    END IF;

    UPDATE tickets SET status = p_target_status WHERE id = p_ticket_id;
    INSERT INTO ticket_history (
        ticket_id, actor_id, event_type, previous_status, new_status, comment_text, diagnosis
    ) VALUES (
        p_ticket_id, p_actor_id, 'STATUS_CHANGED', v_status, p_target_status, p_comment, p_diagnosis
    );

    COMMIT;
    SELECT p_ticket_id AS ticket_id;
END$$
DELIMITER ;
