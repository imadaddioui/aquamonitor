from functools import wraps
from flask import jsonify, session
from werkzeug.security import check_password_hash
from database import get_connection


def authenticate_user(username: str, password: str):
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            "SELECT id, username, nom_complet, email, password_hash, role, actif FROM utilisateur WHERE username = %s",
            (username,),
        )
        user = cur.fetchone()
        if not user or not user["actif"]:
            return None
        if not check_password_hash(user["password_hash"], password):
            return None
        cur.execute("UPDATE utilisateur SET last_login = NOW() WHERE id = %s", (user["id"],))
        conn.commit()
        user.pop("password_hash", None)
        return user
    finally:
        conn.close()


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if "user" not in session:
            return jsonify({"error": "Authentication required"}), 401
        return fn(*args, **kwargs)

    return wrapper


def role_required(*allowed_roles):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = session.get("user")
            if not user:
                return jsonify({"error": "Authentication required"}), 401
            if user.get("role") not in allowed_roles:
                return jsonify({"error": "Insufficient role permissions"}), 403
            return fn(*args, **kwargs)

        return wrapper

    return decorator
