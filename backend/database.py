import mysql.connector
from mysql.connector import pooling
from werkzeug.security import generate_password_hash
from config import Config

_pool = None


def get_pool():
    global _pool
    if _pool is None:
        _pool = pooling.MySQLConnectionPool(
            pool_name="aquamonitor_pool",
            pool_size=10,
            host=Config.MYSQL_HOST,
            port=Config.MYSQL_PORT,
            user=Config.MYSQL_USER,
            password=Config.MYSQL_PASSWORD,
            database=Config.MYSQL_DATABASE,
            autocommit=False,
        )
    return _pool


def get_connection():
    return get_pool().get_connection()


def seed_default_users():
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT COUNT(*) AS cnt FROM utilisateur")
        row = cur.fetchone()
        if row and row["cnt"] == 0:
            users = [
                ("operator", "Clara Moreau", "clara.moreau@aquamonitor.io", generate_password_hash("operator123"), "operator"),
                ("manager", "Karim Benali", "karim.benali@aquamonitor.io", generate_password_hash("manager123"), "technical_manager"),
                ("admin", "Dr. Elena Rostova", "elena.rostova@aquamonitor.io", generate_password_hash("admin123"), "administrator"),
            ]
            cur.executemany(
                """
                INSERT INTO utilisateur (username, nom_complet, email, password_hash, role, actif)
                VALUES (%s, %s, %s, %s, %s, 1)
                """,
                users,
            )
            conn.commit()
    finally:
        conn.close()
