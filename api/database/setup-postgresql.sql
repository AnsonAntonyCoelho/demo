-- Run once as a PostgreSQL administrator, while connected to the postgres database.
\set ON_ERROR_STOP on

CREATE ROLE demo_ui_app
    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
\password demo_ui_app

-- CREATE DATABASE must run outside a transaction block.
CREATE DATABASE demo_ui OWNER demo_ui_app;
REVOKE CONNECT, TEMPORARY ON DATABASE demo_ui FROM PUBLIC;

\connect demo_ui
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO demo_ui_app;
