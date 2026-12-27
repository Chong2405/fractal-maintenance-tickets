-- Install under strict SQL mode. CALL on a connection with no active transaction.
DELIMITER $$
CREATE PROCEDURE sp_assign_ticket(
    IN p_actor_id INT,
    IN p_ticket_id INT,
    IN p_operator_id INT
)
MODIFIES SQL DATA
BEGIN
    DECLARE v_role VARCHAR(8);
    DECLARE v_status VARCHAR(11);
    DECLARE v_assignee_id INT;
    DECLARE v_target_role VARCHAR(8);
    DECLARE v_changed BOOLEAN DEFAULT FALSE;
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
    ELSEIF v_status = 'RESOLVED' THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51006, MESSAGE_TEXT = 'TICKET_RESOLVED';
    END IF;

    SELECT role INTO v_target_role FROM users WHERE id = p_operator_id AND id > 0 FOR SHARE;
    IF v_target_role IS NULL OR v_target_role <> 'OPERATOR' THEN
        SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 51005, MESSAGE_TEXT = 'INVALID_OPERATOR';
    END IF;

    IF v_assignee_id IS NULL OR v_assignee_id <> p_operator_id THEN
        UPDATE tickets SET assignee_id = p_operator_id WHERE id = p_ticket_id;

        INSERT INTO ticket_history (
            ticket_id, actor_id, event_type, previous_assignee_id, new_assignee_id
        ) VALUES (
            p_ticket_id, p_actor_id, IF(v_assignee_id IS NULL, 'ASSIGNED', 'REASSIGNED'),
            v_assignee_id, p_operator_id
        );
        SET v_changed = TRUE;
    END IF;

    COMMIT;
    SELECT p_ticket_id AS ticket_id, v_changed AS changed;
END$$
DELIMITER ;
